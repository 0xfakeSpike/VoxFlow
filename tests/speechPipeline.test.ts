import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/defaults';
import { SpeechPipeline } from '../src/main/speechPipeline';

describe('SpeechPipeline', () => {
  it('skips API calls when audio is silent in real API mode', async () => {
    const fetchMock = vi.fn();
    const pipeline = new SpeechPipeline(fetchMock as unknown as typeof fetch);

    const res = await pipeline.run(
      new Uint8Array(64),
      1000,
      0.001,
      0.003,
      { ...DEFAULT_CONFIG, providerPreset: 'openai', asrApiKey: 'sk-test' },
      'standard',
    );

    expect(res.skipped).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('runs Whisper multipart ASR -> LLM written polish end-to-end and returns cleaned text', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith('/audio/transcriptions')) {
        return new Response(
          JSON.stringify({ text: '嗯那个明天三点不对四点咱们同步一下 voxflow' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.endsWith('/chat/completions')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '明天四点咱们同步一下 VoxFlow。' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('not found', { status: 404 });
    });

    const pipeline = new SpeechPipeline(fetchMock as unknown as typeof fetch);
    const res = await pipeline.run(
      new Uint8Array(2048),
      2200,
      0.05,
      0.2,
      {
        ...DEFAULT_CONFIG,
        providerPreset: 'openai',
        asrProtocol: 'whisper_multipart',
        asrBaseUrl: 'https://api.openai.com/v1',
        llmBaseUrl: 'https://api.openai.com/v1',
        asrApiKey: 'sk-test',
        llmApiKey: 'sk-test',
        enableLlmPolish: true,
      },
      'standard',
      {
        appName: 'Slack',
        bundleId: 'com.tinyspeck.slackmacgap',
        windowTitle: '#dev',
        category: 'chat',
      },
    );

    expect(res.skipped).toBe(false);
    expect(res.rawText).toContain('明天三点不对四点');
    expect(res.polishedText).toBe('明天四点咱们同步一下 VoxFlow。');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gracefully falls back to local polisher when remote LLM fails', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith('/audio/transcriptions')) {
        return new Response(
          JSON.stringify({ text: '嗯帮我看看 voxflow 的日志' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('rate limit', { status: 429 });
    });

    const pipeline = new SpeechPipeline(fetchMock as unknown as typeof fetch);
    const res = await pipeline.run(
      new Uint8Array(2048),
      1800,
      0.06,
      0.22,
      {
        ...DEFAULT_CONFIG,
        providerPreset: 'openai',
        asrProtocol: 'whisper_multipart',
        asrBaseUrl: 'https://api.openai.com/v1',
        llmBaseUrl: 'https://api.openai.com/v1',
        asrApiKey: 'sk-test',
        enableLlmPolish: true,
      },
      'standard',
    );

    expect(res.skipped).toBe(false);
    expect(res.polishedText).toContain('VoxFlow');
    expect(res.polishedText).not.toContain('嗯');
  });

  it('discards Whisper silent hallucinations without invoking LLM', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ text: '谢谢观看。' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const pipeline = new SpeechPipeline(fetchMock as unknown as typeof fetch);
    const res = await pipeline.run(
      new Uint8Array(2048),
      1500,
      0.05,
      0.15,
      {
        ...DEFAULT_CONFIG,
        providerPreset: 'openai',
        asrProtocol: 'whisper_multipart',
        asrBaseUrl: 'https://api.openai.com/v1',
        asrApiKey: 'sk-test',
      },
      'standard',
    );

    expect(res.skipped).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('runs end-to-end in keyless Demo mode', async () => {
    const pipeline = new SpeechPipeline();
    const res = await pipeline.run(
      new Uint8Array(2048),
      1600,
      0.02,
      0.08,
      { ...DEFAULT_CONFIG, providerPreset: 'demo' },
      'concise',
      {
        appName: 'Slack',
        bundleId: 'com.tinyspeck.slackmacgap',
        windowTitle: '#general',
        category: 'chat',
      },
    );

    expect(res.skipped).toBe(false);
    expect(res.isDemo).toBe(true);
    expect(res.polishedText.length).toBeGreaterThan(5);
    expect(res.polishedText).toContain('VoxFlow');
  });

  it('transcribes WAV via OpenRouter native chat_input_audio and supports decoupled Phase-2 async polish', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      calls.push({ url: String(url), body: bodyStr });
      if (bodyStr.includes('input_audio')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '嗯明天三点不对四点开会' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '明天四点开会。' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const pipeline = new SpeechPipeline(fetchMock as unknown as typeof fetch);
    const cfg = {
      ...DEFAULT_CONFIG,
      providerPreset: 'openrouter' as const,
      asrProtocol: 'chat_input_audio' as const,
      asrBaseUrl: 'https://openrouter.ai/api/v1',
      llmBaseUrl: 'https://openrouter.ai/api/v1',
      asrApiKey: 'sk-or-test',
      llmApiKey: 'sk-or-test',
    };

    // Phase 1: Real-time ASR only
    const asr = await pipeline.transcribeOnly(new Uint8Array(512), 1400, 0.05, 0.2, cfg);
    expect(asr.skipped).toBe(false);
    expect(asr.rawText).toBe('嗯明天三点不对四点开会');
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toContain('"type":"input_audio"');

    // Phase 2: Decoupled async LLM polish
    const polish = await pipeline.polishOnly(asr.rawText, cfg, 'standard');
    expect(polish.polishedText).toBe('明天四点开会。');
    expect(calls).toHaveLength(2);
  });

  it('aborts in-flight async polish cleanly when user starts a newer dictation', async () => {
    const pipeline = new SpeechPipeline();
    const controller = new AbortController();
    const promise = pipeline.polishOnly(
      '嗯测试中断',
      { ...DEFAULT_CONFIG, providerPreset: 'demo' },
      'standard',
      undefined,
      controller.signal,
    );
    controller.abort();
    await expect(promise).rejects.toThrow();
  });
});
