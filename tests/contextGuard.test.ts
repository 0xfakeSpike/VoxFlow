import { describe, expect, it } from 'vitest';
import { isSameActiveTarget, sanitizeConfigPatch } from '../src/shared/contextGuard';
import { isLikelyHallucination } from '../src/shared/prompts';
import type { ActiveAppContext } from '../src/shared/types';

describe('First-principles Phase-2 focus guard (isSameActiveTarget)', () => {
  const slackGeneral: ActiveAppContext = {
    appName: 'Slack',
    bundleId: 'com.tinyspeck.slackmacgap',
    windowTitle: '#general - Workspace',
    category: 'chat',
  };

  it('allows replacement when app, bundleId, and windowTitle match', () => {
    expect(isSameActiveTarget(slackGeneral, { ...slackGeneral })).toBe(true);
  });

  it('rejects replacement when user switched channels/tabs within the same app', () => {
    const slackDm: ActiveAppContext = {
      ...slackGeneral,
      windowTitle: 'DM: Alice - Workspace',
    };
    expect(isSameActiveTarget(slackGeneral, slackDm)).toBe(false);
  });

  it('rejects replacement when both contexts are generic fallback values', () => {
    const fallback: ActiveAppContext = {
      appName: 'Active Application',
      bundleId: '',
      windowTitle: '',
      category: 'general',
    };
    expect(isSameActiveTarget(fallback, { ...fallback })).toBe(false);
  });

  it('rejects replacement when user switched to a different application', () => {
    const vscode: ActiveAppContext = {
      appName: 'Visual Studio Code',
      bundleId: 'com.microsoft.VSCode',
      windowTitle: 'index.ts',
      category: 'code_terminal',
    };
    expect(isSameActiveTarget(slackGeneral, vscode)).toBe(false);
  });
});

describe('IPC boundary sanitizer (sanitizeConfigPatch)', () => {
  it('clamps numeric thresholds and drops invalid enum values or unknown keys', () => {
    const clean = sanitizeConfigPatch({
      hotkey: 'not_a_real_hotkey',
      holdThresholdMs: 999999,
      clipboardRestoreDelayMs: 5,
      silenceRmsThreshold: -10,
      defaultMode: 'developer',
      unknownInjectedField: 'evil',
    });

    expect(clean.hotkey).toBeUndefined();
    expect(clean.holdThresholdMs).toBe(1500);
    expect(clean.clipboardRestoreDelayMs).toBe(120);
    expect(clean.silenceRmsThreshold).toBe(0.001);
    expect(clean.defaultMode).toBe('developer');
    expect('unknownInjectedField' in clean).toBe(false);
  });

  it('rejects non-HTTP(S) schemes for API base URLs while allowing valid HTTPS and empty values', () => {
    const clean = sanitizeConfigPatch({
      asrBaseUrl: 'javascript:alert(1)',
      llmBaseUrl: 'file:///etc/passwd',
    });
    expect(clean.asrBaseUrl).toBeUndefined();
    expect(clean.llmBaseUrl).toBeUndefined();

    const valid = sanitizeConfigPatch({
      asrBaseUrl: 'https://openrouter.ai/api/v1',
      llmBaseUrl: '',
    });
    expect(valid.asrBaseUrl).toBe('https://openrouter.ai/api/v1');
    expect(valid.llmBaseUrl).toBe('');
  });
});

describe('Multimodal model refusal filter (isLikelyHallucination)', () => {
  it('filters English and Chinese model audio refusal messages so they are never pasted', () => {
    expect(
      isLikelyHallucination("I'm sorry, but I cannot process audio that is only 0.3 seconds long."),
    ).toBe(true);
    expect(isLikelyHallucination('抱歉，我无法处理这段音频内容。')).toBe(true);
    expect(isLikelyHallucination('明天下午四点半同步上线节奏。')).toBe(false);
  });
});
