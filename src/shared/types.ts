export type DictationPhase =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'polishing_async'
  | 'inserted'
  | 'copied_fallback'
  | 'cancelled'
  | 'error';

export type AsyncReplaceStrategy = 'select_all_replace' | 'undo_replace';

export type TriggerMode = 'hold' | 'toggle';

export type HotkeyPreset =
  | 'right_option'
  | 'option_space'
  | 'f5'
  | 'ctrl_shift_space';

export type PolishMode =
  | 'standard'
  | 'concise'
  | 'verbatim'
  | 'developer'
  | 'translate_en';

export type AppCategory = 'chat' | 'doc_email' | 'code_terminal' | 'browser' | 'general';

export interface ActiveAppContext {
  appName: string;
  bundleId: string;
  windowTitle: string;
  category: AppCategory;
}

export type ProviderPreset = 'openrouter' | 'openai' | 'groq' | 'openai_compatible' | 'demo';

export type AsrProtocol = 'chat_input_audio' | 'whisper_multipart';

export interface AppStyleRule {
  id: string;
  match: string; // App name or bundle id substring (case-insensitive)
  mode: PolishMode;
  enabled: boolean;
}

export interface DictionaryEntry {
  id: string;
  term: string;
  replacement?: string;
}

export interface AppConfig {
  hotkey: HotkeyPreset;
  holdThresholdMs: number;
  defaultMode: PolishMode;
  autoAdaptAppContext: boolean;
  appStyleRules: AppStyleRule[];
  dictionary: DictionaryEntry[];

  // AI Pipeline settings
  providerPreset: ProviderPreset;
  asrProtocol: AsrProtocol;
  asrBaseUrl: string;
  asrApiKey: string;
  asrModel: string;
  asrLanguage: string; // '' for auto-detect (best for CN+EN code-switching)

  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  enableLlmPolish: boolean;
  asyncLlmPolish: boolean;
  asyncReplaceStrategy: AsyncReplaceStrategy;

  // Audio & UX settings
  enableEarcons: boolean;
  silenceDurationMinMs: number;
  silenceRmsThreshold: number;
  clipboardRestoreDelayMs: number;
  preserveClipboard: boolean;
  hudPosition: 'bottom' | 'top';
  launchDashboardOnStart: boolean;
}

export interface LatencyBreakdown {
  audioDurationMs: number;
  asrMs: number;
  polishMs: number;
  injectMs: number;
  totalMs: number;
}

export interface HistoryItem {
  id: string;
  createdAt: number;
  rawText: string;
  polishedText: string;
  mode: PolishMode;
  appContext: ActiveAppContext;
  injectionMethod: 'paste' | 'clipboard_fallback' | 'playground';
  asyncReplaced?: boolean;
  latency: LatencyBreakdown;
  isDemo?: boolean;
}

export interface PermissionStatus {
  platform: NodeJS.Platform;
  microphone: 'granted' | 'denied' | 'not-determined' | 'unknown';
  accessibility: boolean;
  globalHookEngine: 'uiohook' | 'globalShortcut' | 'unavailable';
}

export interface DashboardStateSnapshot {
  config: AppConfig;
  history: HistoryItem[];
  phase: DictationPhase;
  permissions: PermissionStatus;
  lastError: string | null;
}

export interface HudStatePayload {
  phase: DictationPhase;
  triggerMode?: TriggerMode;
  mode: PolishMode;
  appContext?: ActiveAppContext;
  previewText?: string;
  errorMessage?: string;
  latencyMs?: number;
  startedAt?: number;
  hotkeyLabel: string;
}

export interface InjectionResult {
  success: boolean;
  method: 'paste' | 'clipboard_fallback';
  operation?: 'insert' | 'select_all_replace' | 'undo_replace';
  clipboardRestored: boolean;
  durationMs: number;
  error?: string;
}

export interface ProcessAudioPayload {
  wavBytes: Uint8Array;
  durationMs: number;
  rms: number;
  peak: number;
  target?: 'active_app' | 'playground';
}

export const IPC = {
  // Main -> HUD
  HUD_STATE: 'voxflow:hud:state',
  HUD_START_RECORDING: 'voxflow:hud:start-recording',
  HUD_STOP_RECORDING: 'voxflow:hud:stop-recording',
  HUD_CANCEL_RECORDING: 'voxflow:hud:cancel-recording',
  HUD_PLAY_EARCON: 'voxflow:hud:play-earcon',

  // HUD -> Main
  AUDIO_SUBMIT: 'voxflow:audio:submit',
  AUDIO_ERROR: 'voxflow:audio:error',
  HUD_COPY_TEXT: 'voxflow:hud:copy-text',
  HUD_CANCEL_REQUEST: 'voxflow:hud:cancel-request',
  HUD_OPEN_DASHBOARD: 'voxflow:hud:open-dashboard',

  // Dashboard <-> Main
  STATE_GET_INITIAL: 'voxflow:state:get-initial',
  STATE_UPDATE_EVENT: 'voxflow:state:update-event',
  CONFIG_UPDATE: 'voxflow:config:update',
  HISTORY_DELETE: 'voxflow:history:delete',
  HISTORY_CLEAR: 'voxflow:history:clear',
  HISTORY_COPY: 'voxflow:history:copy',
  PERMISSIONS_CHECK: 'voxflow:permissions:check',
  PERMISSIONS_OPEN_SETTINGS: 'voxflow:permissions:open-settings',
  DICTATION_TRIGGER: 'voxflow:dictation:trigger',
  CONNECTION_TEST: 'voxflow:connection:test',
} as const;
