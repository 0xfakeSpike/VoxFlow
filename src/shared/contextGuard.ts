import type { ActiveAppContext, AppConfig, AsyncReplaceStrategy, AsrProtocol, HotkeyPreset, PolishMode, ProviderPreset } from './types';

const GENERIC_APP_NAMES = new Set(['', 'active application', 'active app', 'unknown']);

/**
 * First-principles safety guard before sending destructive Phase-2 replacement (Cmd+A / Cmd+Z).
 * Never treats two unknown/fallback contexts as the same app, and verifies windowTitle continuity
 * so switching tabs, chats, or editor files inside the same app never overwrites the wrong field.
 */
export function isSameActiveTarget(
  initial: ActiveAppContext | undefined,
  current: ActiveAppContext | undefined,
): boolean {
  if (!initial || !current) return false;

  const initName = initial.appName.trim().toLowerCase();
  const currName = current.appName.trim().toLowerCase();
  if (GENERIC_APP_NAMES.has(initName) || GENERIC_APP_NAMES.has(currName)) {
    return false;
  }

  const initBundle = initial.bundleId.trim().toLowerCase();
  const currBundle = current.bundleId.trim().toLowerCase();

  const appMatches =
    initBundle && currBundle ? initBundle === currBundle : initName === currName;

  if (!appMatches) return false;

  const initTitle = initial.windowTitle.trim();
  const currTitle = current.windowTitle.trim();
  if (initTitle && currTitle && initTitle !== currTitle) {
    return false;
  }

  return true;
}

const VALID_HOTKEYS = new Set<HotkeyPreset>(['right_option', 'option_space', 'f5', 'ctrl_shift_space']);
const VALID_MODES = new Set<PolishMode>(['standard', 'concise', 'verbatim', 'developer', 'translate_en']);
const VALID_PROVIDERS = new Set<ProviderPreset>(['openrouter', 'openai', 'groq', 'openai_compatible', 'demo']);
const VALID_PROTOCOLS = new Set<AsrProtocol>(['chat_input_audio', 'whisper_multipart']);
const VALID_STRATEGIES = new Set<AsyncReplaceStrategy>(['select_all_replace', 'undo_replace']);

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function isSafeApiBaseUrl(raw: string): boolean {
  const v = raw.trim();
  if (!v) return true;
  // Reject non-HTTP(S) schemes such as javascript:, file:, data:, etc.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(v)) {
    return /^https?:\/\//i.test(v);
  }
  return true;
}

/**
 * Runtime IPC boundary sanitizer for renderer-originated config updates.
 */
export function sanitizeConfigPatch(raw: unknown): Partial<AppConfig> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const input = raw as Record<string, unknown>;
  const out: Partial<AppConfig> = {};

  if (typeof input.hotkey === 'string' && VALID_HOTKEYS.has(input.hotkey as HotkeyPreset)) {
    out.hotkey = input.hotkey as HotkeyPreset;
  }
  if (typeof input.holdThresholdMs === 'number' && Number.isFinite(input.holdThresholdMs)) {
    out.holdThresholdMs = Math.round(clamp(input.holdThresholdMs, 150, 1500));
  }
  if (typeof input.defaultMode === 'string' && VALID_MODES.has(input.defaultMode as PolishMode)) {
    out.defaultMode = input.defaultMode as PolishMode;
  }
  if (typeof input.autoAdaptAppContext === 'boolean') {
    out.autoAdaptAppContext = input.autoAdaptAppContext;
  }
  if (Array.isArray(input.appStyleRules)) {
    out.appStyleRules = input.appStyleRules
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .slice(0, 100)
      .map((r) => ({
        id: typeof r.id === 'string' ? r.id.slice(0, 64) : '',
        match: typeof r.match === 'string' ? r.match.slice(0, 120) : '',
        mode: VALID_MODES.has(r.mode as PolishMode) ? (r.mode as PolishMode) : 'standard',
        enabled: Boolean(r.enabled),
      }))
      .filter((r) => r.id.length > 0);
  }
  if (Array.isArray(input.dictionary)) {
    out.dictionary = input.dictionary
      .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
      .slice(0, 500)
      .map((d) => ({
        id: typeof d.id === 'string' ? d.id.slice(0, 64) : '',
        term: typeof d.term === 'string' ? d.term.slice(0, 120) : '',
        replacement: typeof d.replacement === 'string' ? d.replacement.slice(0, 120) : undefined,
      }))
      .filter((d) => d.id.length > 0 && d.term.trim().length > 0);
  }
  if (
    typeof input.providerPreset === 'string' &&
    VALID_PROVIDERS.has(input.providerPreset as ProviderPreset)
  ) {
    out.providerPreset = input.providerPreset as ProviderPreset;
  }
  if (
    typeof input.asrProtocol === 'string' &&
    VALID_PROTOCOLS.has(input.asrProtocol as AsrProtocol)
  ) {
    out.asrProtocol = input.asrProtocol as AsrProtocol;
  }
  if (typeof input.asrBaseUrl === 'string' && isSafeApiBaseUrl(input.asrBaseUrl)) {
    out.asrBaseUrl = input.asrBaseUrl.trim().slice(0, 300);
  }
  if (typeof input.asrApiKey === 'string') out.asrApiKey = input.asrApiKey.trim().slice(0, 300);
  if (typeof input.asrModel === 'string') out.asrModel = input.asrModel.trim().slice(0, 160);
  if (typeof input.asrLanguage === 'string') out.asrLanguage = input.asrLanguage.trim().slice(0, 24);
  if (typeof input.llmBaseUrl === 'string' && isSafeApiBaseUrl(input.llmBaseUrl)) {
    out.llmBaseUrl = input.llmBaseUrl.trim().slice(0, 300);
  }
  if (typeof input.llmApiKey === 'string') out.llmApiKey = input.llmApiKey.trim().slice(0, 300);
  if (typeof input.llmModel === 'string') out.llmModel = input.llmModel.trim().slice(0, 160);

  if (typeof input.enableLlmPolish === 'boolean') out.enableLlmPolish = input.enableLlmPolish;
  if (typeof input.asyncLlmPolish === 'boolean') out.asyncLlmPolish = input.asyncLlmPolish;
  if (
    typeof input.asyncReplaceStrategy === 'string' &&
    VALID_STRATEGIES.has(input.asyncReplaceStrategy as AsyncReplaceStrategy)
  ) {
    out.asyncReplaceStrategy = input.asyncReplaceStrategy as AsyncReplaceStrategy;
  }
  if (typeof input.enableEarcons === 'boolean') out.enableEarcons = input.enableEarcons;
  if (
    typeof input.silenceDurationMinMs === 'number' &&
    Number.isFinite(input.silenceDurationMinMs)
  ) {
    out.silenceDurationMinMs = Math.round(clamp(input.silenceDurationMinMs, 100, 2000));
  }
  if (
    typeof input.silenceRmsThreshold === 'number' &&
    Number.isFinite(input.silenceRmsThreshold)
  ) {
    out.silenceRmsThreshold = clamp(input.silenceRmsThreshold, 0.001, 0.2);
  }
  if (
    typeof input.clipboardRestoreDelayMs === 'number' &&
    Number.isFinite(input.clipboardRestoreDelayMs)
  ) {
    out.clipboardRestoreDelayMs = Math.round(clamp(input.clipboardRestoreDelayMs, 120, 1000));
  }
  if (typeof input.preserveClipboard === 'boolean') out.preserveClipboard = input.preserveClipboard;
  if (input.hudPosition === 'bottom' || input.hudPosition === 'top') {
    out.hudPosition = input.hudPosition;
  }
  if (typeof input.launchDashboardOnStart === 'boolean') {
    out.launchDashboardOnStart = input.launchDashboardOnStart;
  }

  return out;
}
