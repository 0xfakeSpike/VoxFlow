import { describe, expect, it } from 'vitest';
import { HotkeyStateMachine } from '../src/shared/hotkeyStateMachine';

describe('HotkeyStateMachine', () => {
  it('supports Hold-to-Talk when key is held longer than threshold', () => {
    const sm = new HotkeyStateMachine(350);

    expect(sm.onKeyDown(1000)).toEqual({ type: 'start', triggerMode: 'hold' });
    // Repeated OS keydown events while held should be ignored
    expect(sm.onKeyDown(1120)).toEqual({ type: 'none' });
    expect(sm.onKeyDown(1240)).toEqual({ type: 'none' });
    expect(sm.getState()).toBe('holding');

    // Released after 500ms -> stops dictation
    expect(sm.onKeyUp(1500)).toEqual({ type: 'stop', triggerMode: 'hold' });
    expect(sm.getState()).toBe('idle');
  });

  it('promotes quick tap (<= threshold) into hands-free Toggle mode', () => {
    const sm = new HotkeyStateMachine(350);

    expect(sm.onKeyDown(2000)).toEqual({ type: 'start', triggerMode: 'hold' });
    // Quick tap released after 120ms -> stays recording in toggle mode
    expect(sm.onKeyUp(2120)).toEqual({ type: 'switch_to_toggle' });
    expect(sm.getState()).toBe('toggled');

    // Second tap stops dictation
    expect(sm.onKeyDown(5000)).toEqual({ type: 'stop', triggerMode: 'toggle' });
    expect(sm.onKeyUp(5100)).toEqual({ type: 'none' });
    expect(sm.getState()).toBe('idle');
  });

  it('cancels cleanly on Escape during both holding and toggled states', () => {
    const sm = new HotkeyStateMachine(350);

    expect(sm.onEscape()).toEqual({ type: 'none' });

    sm.onKeyDown(100);
    expect(sm.onEscape()).toEqual({ type: 'cancel' });
    expect(sm.getState()).toBe('idle');

    // Releasing original key after Escape cancel must not emit stop
    expect(sm.onKeyUp(600)).toEqual({ type: 'none' });

    // Cancel during toggled state
    sm.onKeyDown(1000);
    sm.onKeyUp(1100);
    expect(sm.getState()).toBe('toggled');
    expect(sm.onEscape()).toEqual({ type: 'cancel' });
    expect(sm.getState()).toBe('idle');
  });

  it('supports fallback globalShortcut toggle mode', () => {
    const sm = new HotkeyStateMachine(350);
    expect(sm.onFallbackToggle()).toEqual({ type: 'start', triggerMode: 'toggle' });
    expect(sm.getState()).toBe('toggled');
    expect(sm.onFallbackToggle()).toEqual({ type: 'stop', triggerMode: 'toggle' });
    expect(sm.getState()).toBe('idle');
  });
});
