import { describe, expect, it } from 'vitest';
import {
  analyzeAudioMetrics,
  concatFloat32Chunks,
  downsampleFloat32,
  encodeWav16BitMono,
} from '../src/shared/wavEncoder';

describe('wavEncoder & silence gate', () => {
  it('encodes valid 16-bit mono RIFF/WAVE header and payload', () => {
    const samples = new Float32Array(1600);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / 16000) * 0.5;
    }

    const wav = encodeWav16BitMono(samples, 16000);
    expect(wav.byteLength).toBe(44 + samples.length * 2);

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const riff = String.fromCharCode(wav[0], wav[1], wav[2], wav[3]);
    const wave = String.fromCharCode(wav[8], wav[9], wav[10], wav[11]);
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(16000); // Sample rate
    expect(view.getUint16(34, true)).toBe(16); // Bits per sample
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
  });

  it('downsamples 48kHz audio cleanly to 16kHz', () => {
    const input = new Float32Array(48000); // 1 second at 48kHz
    input.fill(0.25);
    const output = downsampleFloat32(input, 48000, 16000);
    expect(output.length).toBe(16000);
    expect(output[100]).toBeCloseTo(0.25, 4);
  });

  it('flags silence and ultra-short taps as silent while passing active speech', () => {
    const silent = new Float32Array(16000); // 1s silence
    expect(analyzeAudioMetrics(silent, 16000).isSilent).toBe(true);

    const tooShort = new Float32Array(2000); // 125ms loud tap
    tooShort.fill(0.4);
    expect(analyzeAudioMetrics(tooShort, 16000, 350, 0.008).isSilent).toBe(true);

    const speech = new Float32Array(16000); // 1s active tone
    for (let i = 0; i < speech.length; i++) {
      speech[i] = Math.sin((2 * Math.PI * 300 * i) / 16000) * 0.2;
    }
    const metrics = analyzeAudioMetrics(speech, 16000, 350, 0.008);
    expect(metrics.isSilent).toBe(false);
    expect(metrics.durationMs).toBe(1000);
    expect(metrics.rms).toBeGreaterThan(0.1);
  });

  it('concatenates audio chunks accurately', () => {
    const merged = concatFloat32Chunks([new Float32Array([0.1, 0.2]), new Float32Array([0.3])]);
    expect(merged.length).toBe(3);
    expect(merged[2]).toBeCloseTo(0.3, 5);
  });
});
