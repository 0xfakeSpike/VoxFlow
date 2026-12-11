import type {
  AppConfig,
  AppStyleRule,
  AsrProtocol,
  DictionaryEntry,
  HotkeyPreset,
  PermissionStatus,
  PolishMode,
  ProviderPreset,
} from './types';

export const HOTKEY_LABELS: Record<HotkeyPreset, { mac: string; other: string }> = {
  right_option: {
    mac: '右 ⌥ Option',
    other: '右 Alt',
  },
  option_space: {
    mac: '⌥ Option + Space',
    other: 'Alt + Space',
  },
  f5: {
    mac: 'F5',
    other: 'F5',
  },
  ctrl_shift_space: {
    mac: '⌃ + ⇧ + Space',
    other: 'Ctrl + Shift + Space',
  },
};

export const POLISH_MODE_META: Record<
  PolishMode,
  { label: string; shortLabel: string }
> = {
  standard: {
    label: '标准书面语',
    shortLabel: '书面语',
  },
  concise: {
    label: '精炼职场',
    shortLabel: '精炼',
  },
  verbatim: {
    label: '原样加标点',
    shortLabel: '原样',
  },
  developer: {
    label: '技术 / 代码模式',
    shortLabel: '技术',
  },
  translate_en: {
    label: '口说直出英文',
    shortLabel: '直译英文',
  },
};

export const PROVIDER_PRESETS: Record<
  ProviderPreset,
  {
    name: string;
    asrProtocol: AsrProtocol;
    asrBaseUrl: string;
    asrModel: string;
    llmBaseUrl: string;
    llmModel: string;
  }
> = {
  openrouter: {
    name: 'OpenRouter',
    asrProtocol: 'chat_input_audio',
    asrBaseUrl: 'https://openrouter.ai/api/v1',
    asrModel: 'mistralai/voxtral-small-24b-2507',
    llmBaseUrl: 'https://openrouter.ai/api/v1',
    llmModel: 'qwen/qwen-2.5-72b-instruct',
  },
  openai: {
    name: 'OpenAI',
    asrProtocol: 'whisper_multipart',
    asrBaseUrl: 'https://api.openai.com/v1',
    asrModel: 'gpt-4o-mini-transcribe',
    llmBaseUrl: 'https://api.openai.com/v1',
    llmModel: 'gpt-4o-mini',
  },
  groq: {
    name: 'Groq',
    asrProtocol: 'whisper_multipart',
    asrBaseUrl: 'https://api.groq.com/openai/v1',
    asrModel: 'whisper-large-v3-turbo',
    llmBaseUrl: 'https://api.groq.com/openai/v1',
    llmModel: 'llama-3.3-70b-versatile',
  },
  openai_compatible: {
    name: '自定义',
    asrProtocol: 'whisper_multipart',
    asrBaseUrl: 'https://api.openai.com/v1',
    asrModel: 'whisper-1',
    llmBaseUrl: 'https://api.deepseek.com/v1',
    llmModel: 'deepseek-chat',
  },
  demo: {
    name: '免 Key',
    asrProtocol: 'chat_input_audio',
    asrBaseUrl: '',
    asrModel: 'demo-asr',
    llmBaseUrl: '',
    llmModel: 'demo-polisher',
  },
};

export const DEFAULT_APP_STYLE_RULES: AppStyleRule[] = [
  { id: 'rule-vscode', match: 'Visual Studio Code', mode: 'developer', enabled: true },
  { id: 'rule-cursor', match: 'Cursor', mode: 'developer', enabled: true },
  { id: 'rule-terminal', match: 'Terminal', mode: 'developer', enabled: true },
  { id: 'rule-iterm', match: 'iTerm', mode: 'developer', enabled: true },
  { id: 'rule-slack', match: 'Slack', mode: 'concise', enabled: true },
  { id: 'rule-wechat', match: 'WeChat', mode: 'concise', enabled: true },
  { id: 'rule-feishu', match: 'Lark', mode: 'concise', enabled: true },
  { id: 'rule-mail', match: 'Mail', mode: 'standard', enabled: true },
  { id: 'rule-notion', match: 'Notion', mode: 'standard', enabled: true },
];

export const DEFAULT_DICTIONARY: DictionaryEntry[] = [
  { id: 'dict-1', term: 'VoxFlow' },
  { id: 'dict-2', term: 'TypeScript' },
  { id: 'dict-3', term: 'Electron' },
  { id: 'dict-4', term: 'Kubernetes', replacement: 'Kubernetes' },
  { id: 'dict-5', term: 'Manus' },
];

export const DEFAULT_CONFIG: AppConfig = {
  hotkey: 'right_option',
  holdThresholdMs: 350,
  defaultMode: 'standard',
  autoAdaptAppContext: true,
  appStyleRules: DEFAULT_APP_STYLE_RULES,
  dictionary: DEFAULT_DICTIONARY,

  providerPreset: 'openrouter',
  asrProtocol: PROVIDER_PRESETS.openrouter.asrProtocol,
  asrBaseUrl: PROVIDER_PRESETS.openrouter.asrBaseUrl,
  asrApiKey: '',
  asrModel: PROVIDER_PRESETS.openrouter.asrModel,
  asrLanguage: '',

  llmBaseUrl: PROVIDER_PRESETS.openrouter.llmBaseUrl,
  llmApiKey: '',
  llmModel: PROVIDER_PRESETS.openrouter.llmModel,
  enableLlmPolish: true,
  asyncLlmPolish: true,
  asyncReplaceStrategy: 'select_all_replace',

  enableEarcons: true,
  silenceDurationMinMs: 350,
  silenceRmsThreshold: 0.008,
  clipboardRestoreDelayMs: 320,
  preserveClipboard: true,
  hudPosition: 'bottom',
  launchDashboardOnStart: true,
};

export function getHotkeyDisplayLabel(preset: HotkeyPreset, platform: string = 'darwin'): string {
  const meta = HOTKEY_LABELS[preset] ?? HOTKEY_LABELS.right_option;
  return platform === 'darwin' ? meta.mac : meta.other;
}

/**
 * Returns the actual active hotkey label shown across HUD, Tray, Sidebar, and Overview,
 * accounting for automatic fallback when native uiohook is inactive (e.g. macOS pre-Accessibility).
 */
export function getEffectiveHotkeyLabel(
  preset: HotkeyPreset,
  engine: PermissionStatus['globalHookEngine'],
  platform: string = 'darwin',
): string {
  if (engine === 'globalShortcut' && preset === 'right_option') {
    return platform === 'darwin' ? '⌥ Option + Space' : 'Alt + Space';
  }
  return getHotkeyDisplayLabel(preset, platform);
}
