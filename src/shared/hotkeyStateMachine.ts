import type { TriggerMode } from './types';

export type HotkeyMachineState = 'idle' | 'holding' | 'toggled';

export type HotkeyAction =
  | { type: 'none' }
  | { type: 'start'; triggerMode: TriggerMode }
  | { type: 'switch_to_toggle' }
  | { type: 'stop'; triggerMode: TriggerMode }
  | { type: 'cancel' };

/**
 * Hybrid Push-to-Talk + Toggle state machine (inspired by Wispr Flow / Typeless):
 * - Press & hold > holdThresholdMs, then release => stops dictation immediately (Hold-to-Talk).
 * - Quick tap (press & release <= holdThresholdMs) => stays recording in Toggle mode;
 *   pressing the hotkey a second time stops dictation.
 * - Pressing Escape at any active state cancels cleanly.
 */
export class HotkeyStateMachine {
  private state: HotkeyMachineState = 'idle';
  private keyDownAt: number | null = null;
  private isKeyHeld = false;
  private holdThresholdMs: number;

  constructor(holdThresholdMs = 350) {
    this.holdThresholdMs = holdThresholdMs;
  }

  setHoldThreshold(ms: number): void {
    this.holdThresholdMs = Math.max(150, Math.min(1500, ms));
  }

  getState(): HotkeyMachineState {
    return this.state;
  }

  reset(): void {
    this.state = 'idle';
    this.keyDownAt = null;
    this.isKeyHeld = false;
  }

  onKeyDown(now: number = Date.now()): HotkeyAction {
    // Ignore OS key-repeat events while the hotkey is already held down
    if (this.isKeyHeld) {
      return { type: 'none' };
    }
    this.isKeyHeld = true;

    if (this.state === 'idle') {
      this.state = 'holding';
      this.keyDownAt = now;
      return { type: 'start', triggerMode: 'hold' };
    }

    if (this.state === 'toggled') {
      this.state = 'idle';
      this.keyDownAt = null;
      return { type: 'stop', triggerMode: 'toggle' };
    }

    return { type: 'none' };
  }

  onKeyUp(now: number = Date.now()): HotkeyAction {
    if (!this.isKeyHeld) {
      return { type: 'none' };
    }
    this.isKeyHeld = false;

    if (this.state === 'holding') {
      const elapsed = this.keyDownAt !== null ? now - this.keyDownAt : 0;
      this.keyDownAt = null;

      if (elapsed >= this.holdThresholdMs) {
        this.state = 'idle';
        return { type: 'stop', triggerMode: 'hold' };
      }

      // Short tap: seamlessly promote to hands-free toggle mode
      this.state = 'toggled';
      return { type: 'switch_to_toggle' };
    }

    return { type: 'none' };
  }

  onEscape(): HotkeyAction {
    if (this.state === 'idle') {
      return { type: 'none' };
    }
    this.state = 'idle';
    this.keyDownAt = null;
    this.isKeyHeld = false;
    return { type: 'cancel' };
  }

  /**
   * Used by fallback globalShortcut (which only supports keydown events, no keyup).
   */
  onFallbackToggle(): HotkeyAction {
    this.isKeyHeld = false;
    this.keyDownAt = null;

    if (this.state === 'idle') {
      this.state = 'toggled';
      return { type: 'start', triggerMode: 'toggle' };
    }

    this.state = 'idle';
    return { type: 'stop', triggerMode: 'toggle' };
  }
}
