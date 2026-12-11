import { globalShortcut, systemPreferences } from 'electron';
import { HotkeyStateMachine, type HotkeyAction } from '../shared/hotkeyStateMachine';
import type { HotkeyPreset, PermissionStatus } from '../shared/types';

type UiohookModule = typeof import('uiohook-napi');

export interface HotkeyMonitorCallbacks {
  onAction: (action: HotkeyAction) => void;
  onUserKeyActivity?: () => void;
}

const FALLBACK_ACCELERATORS: Record<HotkeyPreset, string> = {
  right_option: 'Alt+Space',
  option_space: 'Alt+Space',
  f5: 'F5',
  ctrl_shift_space: 'Control+Shift+Space',
};

export class GlobalHotkeyMonitor {
  private machine: HotkeyStateMachine;
  private preset: HotkeyPreset;
  private callbacks: HotkeyMonitorCallbacks;
  private engine: PermissionStatus['globalHookEngine'] = 'unavailable';

  private uiohookMod: UiohookModule | null = null;
  private pressedKeys = new Set<number>();
  private started = false;
  private fallbackEscapeRegistered = false;
  private keyDownHandler: ((e: { keycode: number }) => void) | null = null;
  private keyUpHandler: ((e: { keycode: number }) => void) | null = null;

  constructor(preset: HotkeyPreset, holdThresholdMs: number, callbacks: HotkeyMonitorCallbacks) {
    this.preset = preset;
    this.machine = new HotkeyStateMachine(holdThresholdMs);
    this.callbacks = callbacks;
  }

  getEngine(): PermissionStatus['globalHookEngine'] {
    return this.engine;
  }

  resetState(): void {
    this.machine.reset();
    this.pressedKeys.clear();
    this.setFallbackEscapeEnabled(false);
  }

  /**
   * In globalShortcut fallback mode, temporarily bind Escape ONLY while actively listening
   * so the user can cancel dictation without interfering with Escape in other apps when idle.
   */
  setFallbackEscapeEnabled(enabled: boolean): void {
    if (this.engine !== 'globalShortcut') return;
    if (enabled && !this.fallbackEscapeRegistered) {
      try {
        this.fallbackEscapeRegistered = globalShortcut.register('Escape', () => {
          const action = this.machine.onEscape();
          if (action.type !== 'none') {
            this.callbacks.onAction(action);
          }
          this.setFallbackEscapeEnabled(false);
        });
      } catch {
        this.fallbackEscapeRegistered = false;
      }
    } else if (!enabled && this.fallbackEscapeRegistered) {
      try {
        globalShortcut.unregister('Escape');
      } catch {
        // Ignore if app is quitting
      }
      this.fallbackEscapeRegistered = false;
    }
  }

  updateConfig(preset: HotkeyPreset, holdThresholdMs: number): void {
    const presetChanged = preset !== this.preset;
    this.preset = preset;
    this.machine.setHoldThreshold(holdThresholdMs);

    if (presetChanged && this.engine === 'globalShortcut') {
      this.registerFallbackShortcut();
    }
  }

  start(): PermissionStatus['globalHookEngine'] {
    if (this.started) return this.engine;
    this.started = true;

    // Attempt true Hold-to-Talk hook via uiohook-napi first
    if (this.tryStartUiohook()) {
      this.engine = 'uiohook';
      return this.engine;
    }

    // Fallback to Electron globalShortcut (Toggle mode)
    if (this.registerFallbackShortcut()) {
      this.engine = 'globalShortcut';
      return this.engine;
    }

    this.engine = 'unavailable';
    return this.engine;
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.machine.reset();
    this.pressedKeys.clear();

    if (this.uiohookMod) {
      try {
        if (this.keyDownHandler) {
          this.uiohookMod.uIOhook.off('keydown', this.keyDownHandler);
          this.keyDownHandler = null;
        }
        if (this.keyUpHandler) {
          this.uiohookMod.uIOhook.off('keyup', this.keyUpHandler);
          this.keyUpHandler = null;
        }
        this.uiohookMod.uIOhook.stop();
      } catch {
        // Ignore shutdown errors
      }
    }
    this.fallbackEscapeRegistered = false;
    try {
      globalShortcut.unregisterAll();
    } catch {
      // Ignore if app is quitting
    }
  }

  private tryStartUiohook(): boolean {
    // Allow disabling native hook in headless CI/sandbox tests via env flag
    if (process.env.VOXFLOW_DISABLE_UIOHOOK === '1') {
      return false;
    }

    // On macOS, uiohook silently receives zero key events if Accessibility is not granted yet.
    // Fall back cleanly to Electron globalShortcut (Option+Space / F5) so the hotkey works immediately!
    if (process.platform === 'darwin' && !systemPreferences.isTrustedAccessibilityClient(false)) {
      console.warn(
        '[VoxFlow Hotkey] macOS Accessibility not granted yet; using globalShortcut fallback until authorized.',
      );
      return false;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('uiohook-napi') as UiohookModule;
      const { uIOhook, UiohookKey } = mod;

      // Remove any previously registered listeners before binding fresh ones
      if (this.keyDownHandler) uIOhook.off('keydown', this.keyDownHandler);
      if (this.keyUpHandler) uIOhook.off('keyup', this.keyUpHandler);

      this.keyDownHandler = (e) => {
        this.pressedKeys.add(e.keycode);

        if (e.keycode === UiohookKey.Escape && this.machine.getState() !== 'idle') {
          const action = this.machine.onEscape();
          if (action.type !== 'none') this.callbacks.onAction(action);
          return;
        }

        if (this.isPresetActivatedOnKeyDown(e.keycode, UiohookKey)) {
          const action = this.machine.onKeyDown(Date.now());
          if (action.type !== 'none') this.callbacks.onAction(action);
          return;
        }

        // Notify orchestrator when user types manually so background Phase-2 Cmd+A never overwrites user edits
        const isPureModifier =
          e.keycode === UiohookKey.Alt ||
          e.keycode === UiohookKey.AltRight ||
          e.keycode === UiohookKey.Ctrl ||
          e.keycode === UiohookKey.CtrlRight ||
          e.keycode === UiohookKey.Shift ||
          e.keycode === UiohookKey.ShiftRight ||
          e.keycode === UiohookKey.Meta ||
          e.keycode === UiohookKey.MetaRight;
        if (!isPureModifier && this.machine.getState() === 'idle') {
          this.callbacks.onUserKeyActivity?.();
        }
      };

      this.keyUpHandler = (e) => {
        this.pressedKeys.delete(e.keycode);

        if (this.isPresetReleasedOnKeyUp(e.keycode, UiohookKey)) {
          const action = this.machine.onKeyUp(Date.now());
          if (action.type !== 'none') this.callbacks.onAction(action);
        }
      };

      uIOhook.on('keydown', this.keyDownHandler);
      uIOhook.on('keyup', this.keyUpHandler);

      uIOhook.start();
      this.uiohookMod = mod;
      return true;
    } catch (err) {
      console.warn('[VoxFlow Hotkey] uiohook-napi unavailable, falling back to globalShortcut:', err);
      return false;
    }
  }

  private isPresetActivatedOnKeyDown(
    keycode: number,
    K: UiohookModule['UiohookKey'],
  ): boolean {
    switch (this.preset) {
      case 'right_option':
        return keycode === K.AltRight;
      case 'f5':
        return keycode === K.F5;
      case 'option_space': {
        const altHeld = this.pressedKeys.has(K.Alt) || this.pressedKeys.has(K.AltRight);
        return (keycode === K.Space && altHeld) || ((keycode === K.Alt || keycode === K.AltRight) && this.pressedKeys.has(K.Space));
      }
      case 'ctrl_shift_space': {
        const ctrlHeld = this.pressedKeys.has(K.Ctrl) || this.pressedKeys.has(K.CtrlRight);
        const shiftHeld = this.pressedKeys.has(K.Shift) || this.pressedKeys.has(K.ShiftRight);
        return keycode === K.Space && ctrlHeld && shiftHeld;
      }
      default:
        return false;
    }
  }

  private isPresetReleasedOnKeyUp(
    keycode: number,
    K: UiohookModule['UiohookKey'],
  ): boolean {
    switch (this.preset) {
      case 'right_option':
        return keycode === K.AltRight;
      case 'f5':
        return keycode === K.F5;
      case 'option_space':
        return keycode === K.Space || keycode === K.Alt || keycode === K.AltRight;
      case 'ctrl_shift_space':
        return (
          keycode === K.Space ||
          keycode === K.Ctrl ||
          keycode === K.CtrlRight ||
          keycode === K.Shift ||
          keycode === K.ShiftRight
        );
      default:
        return false;
    }
  }

  private registerFallbackShortcut(): boolean {
    try {
      this.fallbackEscapeRegistered = false;
      globalShortcut.unregisterAll();
      const accel = FALLBACK_ACCELERATORS[this.preset] ?? 'Alt+Space';
      const ok = globalShortcut.register(accel, () => {
        const action = this.machine.onFallbackToggle();
        this.setFallbackEscapeEnabled(action.type === 'start');
        if (action.type !== 'none') {
          this.callbacks.onAction(action);
        }
      });
      return ok;
    } catch (err) {
      console.error('[VoxFlow Hotkey] Failed to register fallback globalShortcut:', err);
      return false;
    }
  }
}
