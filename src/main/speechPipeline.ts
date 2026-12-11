import {
  buildAsrPrompt,
  buildPolishMessages,
  isLikelyHallucination,
  localRuleBasedPolish,
  sanitizePolishedOutput,
} from '../shared/prompts';
import type { ActiveAppContext, AppConfig, PolishMode } from '../shared/types';

export interface PipelineRunResult {
  skipped: boolean;
  skipReason?: string;
  rawText: string;
  polishedText: string;
  asrMs: number;
  polishMs: number;
  isDemo: boolean;
}

export interface AsrStageResult {
  skipped: boolean;
  skipReason?: string;
  rawText: string;
  asrMs: number;
  isDemo: boolean;
}

export interface PolishStageResult {
  polishedText: string;
  polishMs: number;
}

const DEMO_UTTERANCES: Array<{ category: string; raw: string }> = [
  {
    category: 'chat',
    raw: '嗯那个我们下午三点，不对，四点半同步一下 voxflow 的上线进度吧，就是把延迟再压一下',
  },
  {
    category: 'doc_email',
    raw: '呃各位好，关于本周桌面端语音输入的进展，第一我们已经打通了全局热键，第二完成了无损剪贴板注入，第三下周二前完成灰度测试',
  },
  {
    category: 'code_terminal',
    raw: '帮我把 typescript 里的 clipboard restore delay 改成三千毫秒，不对，三百毫秒，然后跑一下 vitest',
  },
  {
    category: 'general',
    raw: '嗯我觉得这个方案其实整体挺清晰的，就是说在 macOS 上用非激活浮窗，这样不会打断用户原本的输入焦点',
  },
];

let demoCursor = 0;

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function extractReadableApiError(rawBody: string, fallbackStatusText: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) return fallbackStatusText || '未知错误';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: {
        message?: string;
        code?: number | string;
        metadata?: { raw?: string; provider_name?: string };
      };
      message?: string;
    };
    const parts: string[] = [];
    const msg = parsed.error?.message || parsed.message;
    if (msg) parts.push(msg);
    const provider = parsed.error?.metadata?.provider_name;
    if (provider) parts.push(`[Provider: ${provider}]`);
    const rawMeta = parsed.error?.metadata?.raw;
    if (rawMeta && rawMeta !== msg) {
      parts.push(rawMeta.slice(0, 260));
    }
    if (parts.length > 0) {
      return parts.join(' ');
    }
  } catch {
    // Not JSON — return raw text directly
  }
  return trimmed.slice(0, 500);
}

function buildAuthHeaders(
  baseUrl: string,
  apiKey: string,
  extra?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey.trim()}`,
    ...(extra ?? {}),
  };
  if (baseUrl.toLowerCase().includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://voxflow.local';
    headers['X-Title'] = 'VoxFlow Desktop Voice Input';
  }
  return headers;
}

export class SpeechPipeline {
  private fetchImpl: typeof fetch;

  constructor(fetchImpl: typeof fetch = globalThis.fetch) {
    this.fetchImpl = fetchImpl;
  }

  private shouldUseDemo(config: AppConfig): boolean {
    return config.providerPreset === 'demo' || !config.asrApiKey.trim();
  }

  /**
   * Phase 1 (Latency-critical): Local silence gate + fast ASR transcription only.
   * Allows immediate optimistic injection into the active cursor without waiting for LLM.
   */
  async transcribeOnly(
    wavBytes: Uint8Array,
    durationMs: number,
    rms: number,
    peak: number,
    config: AppConfig,
    appContext?: ActiveAppContext,
  ): Promise<AsrStageResult> {
    const isSilent =
      durationMs < config.silenceDurationMinMs ||
      (rms < config.silenceRmsThreshold && peak < config.silenceRmsThreshold * 3.5);

    if (isSilent && !this.shouldUseDemo(config)) {
      return {
        skipped: true,
        skipReason: '未检测到有效人声，已自动忽略',
        rawText: '',
        asrMs: 0,
        isDemo: false,
      };
    }

    if (this.shouldUseDemo(config)) {
      if (durationMs < 250) {
        return {
          skipped: true,
          skipReason: '按键时间过短，已忽略',
          rawText: '',
          asrMs: 0,
          isDemo: true,
        };
      }
      const asrStart = Date.now();
      await new Promise((r) => setTimeout(r, 180));
      const matched =
        DEMO_UTTERANCES.find((u) => u.category === appContext?.category) ??
        DEMO_UTTERANCES[demoCursor % DEMO_UTTERANCES.length];
      demoCursor += 1;
      return {
        skipped: false,
        rawText: matched.raw,
        asrMs: Date.now() - asrStart,
        isDemo: true,
      };
    }

    const asrStart = Date.now();
    const rawText = await this.transcribeWav(wavBytes, config, appContext);
    const asrMs = Date.now() - asrStart;

    if (isLikelyHallucination(rawText)) {
      return {
        skipped: true,
        skipReason: '识别结果为空或疑似静音幻觉，已忽略',
        rawText,
        asrMs,
        isDemo: false,
      };
    }

    return {
      skipped: false,
      rawText,
      asrMs,
      isDemo: false,
    };
  }

  /**
   * Phase 2 (Asynchronous, non-blocking): Written-language LLM polish with AbortSignal support.
   * TODO(token-opt): Support incremental clause/diff polishing instead of full-text replacement
   * to reduce token consumption during long continuous dictation sessions.
   */
  async polishOnly(
    rawText: string,
    config: AppConfig,
    mode: PolishMode,
    appContext?: ActiveAppContext,
    signal?: AbortSignal,
  ): Promise<PolishStageResult> {
    const polishStart = Date.now();
    if (!config.enableLlmPolish) {
      return { polishedText: rawText.trim(), polishMs: 0 };
    }

    if (this.shouldUseDemo(config)) {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const timer = setTimeout(resolve, 420);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
      const polishedText = localRuleBasedPolish(rawText, mode, config.dictionary);
      return {
        polishedText: polishedText || rawText.trim(),
        polishMs: Date.now() - polishStart,
      };
    }

    const llmKey = config.llmApiKey.trim() || config.asrApiKey.trim();
    if (llmKey && config.llmBaseUrl.trim()) {
      try {
        const polishedText = await this.polishWithLlm(
          rawText,
          config,
          mode,
          appContext,
          llmKey,
          signal,
        );
        return {
          polishedText: polishedText || rawText.trim(),
          polishMs: Date.now() - polishStart,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        console.warn('[VoxFlow Pipeline] LLM polish failed, falling back to local polisher:', err);
      }
    }

    const fallbackText = localRuleBasedPolish(rawText, mode, config.dictionary);
    return {
      polishedText: fallbackText || rawText.trim(),
      polishMs: Date.now() - polishStart,
    };
  }

  /**
   * Synchronous convenience wrapper combining Phase 1 + Phase 2 when asyncLlmPolish is disabled.
   */
  async run(
    wavBytes: Uint8Array,
    durationMs: number,
    rms: number,
    peak: number,
    config: AppConfig,
    mode: PolishMode,
    appContext?: ActiveAppContext,
  ): Promise<PipelineRunResult> {
    const asr = await this.transcribeOnly(wavBytes, durationMs, rms, peak, config, appContext);
    if (asr.skipped) {
      return {
        skipped: true,
        skipReason: asr.skipReason,
        rawText: asr.rawText,
        polishedText: '',
        asrMs: asr.asrMs,
        polishMs: 0,
        isDemo: asr.isDemo,
      };
    }

    const polish = await this.polishOnly(asr.rawText, config, mode, appContext);
    return {
      skipped: false,
      rawText: asr.rawText,
      polishedText: polish.polishedText,
      asrMs: asr.asrMs,
      polishMs: polish.polishMs,
      isDemo: asr.isDemo,
    };
  }

  async testConnection(config: AppConfig): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const start = Date.now();
    if (config.providerPreset === 'demo') {
      return {
        ok: true,
        message: '本地体验模式就绪（无需 API Key）',
        latencyMs: 1,
      };
    }

    const apiKey = config.llmApiKey.trim() || config.asrApiKey.trim();
    const baseUrl = trimSlash(config.llmBaseUrl.trim() || config.asrBaseUrl.trim());
    if (!apiKey || !baseUrl) {
      return {
        ok: false,
        message: '请先填写 API Base URL 与 API Key',
        latencyMs: 0,
      };
    }

    try {
      const res = await this.fetchImpl(`${baseUrl}/models`, {
        method: 'GET',
        headers: buildAuthHeaders(baseUrl, apiKey),
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        return {
          ok: false,
          message: `接口返回 HTTP ${res.status}: ${body.slice(0, 120) || res.statusText}`,
          latencyMs: Date.now() - start,
        };
      }

      return {
        ok: true,
        message: `连接成功（${res.status} OK）`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : '网络连接失败',
        latencyMs: Date.now() - start,
      };
    }
  }

  private async transcribeWav(
    wavBytes: Uint8Array,
    config: AppConfig,
    appContext?: ActiveAppContext,
  ): Promise<string> {
    const useChatAudio =
      config.asrProtocol === 'chat_input_audio' ||
      config.asrBaseUrl.toLowerCase().includes('openrouter.ai');

    if (useChatAudio) {
      return this.transcribeViaChatInputAudio(wavBytes, config, appContext);
    }

    const endpoint = `${trimSlash(config.asrBaseUrl)}/audio/transcriptions`;
    const form = new FormData();
    const wavArrayBuffer = new ArrayBuffer(wavBytes.byteLength);
    new Uint8Array(wavArrayBuffer).set(wavBytes);
    const blob = new Blob([wavArrayBuffer], { type: 'audio/wav' });
    form.append('file', blob, 'speech.wav');
    form.append('model', config.asrModel);
    form.append('response_format', 'json');
    form.append('temperature', '0');

    if (config.asrLanguage.trim()) {
      form.append('language', config.asrLanguage.trim());
    }

    const promptHint = buildAsrPrompt(config.dictionary, appContext);
    if (promptHint) {
      form.append('prompt', promptHint);
    }

    const res = await this.fetchImpl(endpoint, {
      method: 'POST',
      headers: buildAuthHeaders(config.asrBaseUrl, config.asrApiKey),
      body: form,
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[VoxFlow ASR Error]', res.status, config.asrModel, detail);
      const readable = extractReadableApiError(detail, res.statusText);
      throw new Error(`ASR 请求失败 (HTTP ${res.status} · ${config.asrModel}): ${readable}`);
    }

    const json = (await res.json()) as { text?: string };
    return (json.text ?? '').trim();
  }

  /**
   * Native multimodal WAV transcription over /chat/completions using `input_audio`
   * (used by OpenRouter + Gemini Flash Lite so a single API key powers both ASR and LLM polish).
   */
  private async transcribeViaChatInputAudio(
    wavBytes: Uint8Array,
    config: AppConfig,
    appContext?: ActiveAppContext,
  ): Promise<string> {
    const endpoint = `${trimSlash(config.asrBaseUrl)}/chat/completions`;
    const wavBase64 = Buffer.from(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength).toString(
      'base64',
    );
    const promptHint = buildAsrPrompt(config.dictionary, appContext);
    const langHint = config.asrLanguage.trim()
      ? `主要语言提示：${config.asrLanguage.trim()}。`
      : '支持中文、英文及中英混排自动识别。';

    const instruction = [
      '请将音频中的人声原样逐字转写为纯文本，只输出转写内容本身，不要添加任何解释、引号或前缀。',
      '如果音频中没有清晰人声（仅有静音、电流声或环境噪音），请只回复：EMPTY',
      langHint,
      promptHint,
    ]
      .filter(Boolean)
      .join(' ');

    const res = await this.fetchImpl(endpoint, {
      method: 'POST',
      headers: buildAuthHeaders(config.asrBaseUrl, config.asrApiKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({
        model: config.asrModel,
        temperature: 0,
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: instruction },
              {
                type: 'input_audio',
                input_audio: {
                  data: wavBase64,
                  format: 'wav',
                },
              },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[VoxFlow Audio Error]', res.status, config.asrModel, detail);
      const readable = extractReadableApiError(detail, res.statusText);
      throw new Error(`音频转写失败 (HTTP ${res.status} · ${config.asrModel}): ${readable}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = (json.choices?.[0]?.message?.content ?? '').trim();
    if (!raw || /^EMPTY[.。!\s]*$/i.test(raw)) {
      return '';
    }
    return sanitizePolishedOutput(raw);
  }

  private async polishWithLlm(
    rawText: string,
    config: AppConfig,
    mode: PolishMode,
    appContext: ActiveAppContext | undefined,
    apiKey: string,
    externalSignal?: AbortSignal,
  ): Promise<string> {
    const endpoint = `${trimSlash(config.llmBaseUrl)}/chat/completions`;
    const messages = buildPolishMessages(rawText, mode, config.dictionary, appContext);
    const timeoutSignal = AbortSignal.timeout(15000);
    const combinedSignal = externalSignal
      ? AbortSignal.any([externalSignal, timeoutSignal])
      : timeoutSignal;

    const res = await this.fetchImpl(endpoint, {
      method: 'POST',
      headers: buildAuthHeaders(config.llmBaseUrl, apiKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({
        model: config.llmModel,
        messages,
        temperature: 0.15,
        max_tokens: 1024,
      }),
      signal: combinedSignal,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[VoxFlow LLM Error]', res.status, config.llmModel, detail);
      const readable = extractReadableApiError(detail, res.statusText);
      throw new Error(`LLM 润色失败 (HTTP ${res.status} · ${config.llmModel}): ${readable}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content ?? '';
    return sanitizePolishedOutput(content);
  }
}
