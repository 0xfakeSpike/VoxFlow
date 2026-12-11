export type EarconKind = 'start' | 'stop' | 'success' | 'cancel' | 'error';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  gainPeak: number,
  delaySec = 0,
  type: OscillatorType = 'sine',
): void {
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.014, durationSec * 0.3));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

/**
 * Plays crisp, understated macOS-style tactile earcons without external audio files.
 */
export function playEarcon(kind: EarconKind): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (kind) {
    case 'start':
      // Gentle upward pop
      playTone(ctx, 520, 740, 0.085, 0.06, 0, 'sine');
      break;
    case 'stop':
      // Soft downward click
      playTone(ctx, 620, 440, 0.07, 0.05, 0, 'sine');
      break;
    case 'success':
      // Pleasant two-note crystalline chime
      playTone(ctx, 660, 660, 0.08, 0.05, 0, 'sine');
      playTone(ctx, 880, 920, 0.11, 0.055, 0.055, 'sine');
      break;
    case 'cancel':
      // Subtle muted thud
      playTone(ctx, 320, 210, 0.09, 0.05, 0, 'triangle');
      break;
    case 'error':
      // Short low double pulse
      playTone(ctx, 260, 240, 0.09, 0.06, 0, 'triangle');
      playTone(ctx, 220, 190, 0.11, 0.06, 0.11, 'triangle');
      break;
  }
}
