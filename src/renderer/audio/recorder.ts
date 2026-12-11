import {
  analyzeAudioMetrics,
  concatFloat32Chunks,
  downsampleFloat32,
  encodeWav16BitMono,
} from '../../shared/wavEncoder';

export interface RecordedAudioResult {
  wavBytes: Uint8Array;
  durationMs: number;
  rms: number;
  peak: number;
}

const BAR_COUNT = 16;

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private silentGainNode: GainNode | null = null;
  private chunks: Float32Array[] = [];
  private sampleRate = 48000;
  private startedAt = 0;
  private rafId: number | null = null;
  private recording = false;
  private sessionToken = 0;

  async start(onLevels: (bars: number[]) => void): Promise<void> {
    this.cleanup();
    const myToken = ++this.sessionToken;
    this.chunks = [];
    this.startedAt = performance.now();
    this.recording = true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      // Race guard: user released/cancelled before getUserMedia resolved — release mic immediately!
      if (!this.recording || myToken !== this.sessionToken) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;

      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new Ctx();
      this.sampleRate = this.audioCtx.sampleRate;

      this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = 64;
      this.analyserNode.smoothingTimeConstant = 0.72;

      // ScriptProcessorNode is universally supported in Electron Chromium without separate Worklet bundle plumbing
      this.processorNode = this.audioCtx.createScriptProcessor(4096, 1, 1);
      this.processorNode.onaudioprocess = (event) => {
        if (!this.recording) return;
        const input = event.inputBuffer.getChannelData(0);
        this.chunks.push(new Float32Array(input));
      };

      // Route through a zero-gain node to destination to drive onaudioprocess with zero audio feedback
      this.silentGainNode = this.audioCtx.createGain();
      this.silentGainNode.gain.value = 0;

      this.sourceNode.connect(this.analyserNode);
      this.analyserNode.connect(this.processorNode);
      this.processorNode.connect(this.silentGainNode);
      this.silentGainNode.connect(this.audioCtx.destination);

      const freqData = new Uint8Array(this.analyserNode.frequencyBinCount);
      const tick = () => {
        if (!this.recording || !this.analyserNode) return;
        this.analyserNode.getByteFrequencyData(freqData);
        const bars: number[] = [];
        const step = Math.max(1, Math.floor(freqData.length / BAR_COUNT));
        for (let i = 0; i < BAR_COUNT; i++) {
          const val = freqData[Math.min(i * step, freqData.length - 1)] / 255;
          // Shape bars slightly fuller in the middle for a pleasing voice pill silhouette
          const centerWeight = 0.7 + 0.3 * Math.sin((i / (BAR_COUNT - 1)) * Math.PI);
          bars.push(Math.min(1, Math.max(0.12, val * 1.35 * centerWeight)));
        }
        onLevels(bars);
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    } catch (err) {
      if (!this.recording || myToken !== this.sessionToken) {
        return;
      }
      const errName = err instanceof DOMException ? err.name : '';
      this.cleanup();
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        throw new Error('麦克风权限被拒绝，请在「系统设置 → 隐私与安全性 → 麦克风」中允许 VoxFlow');
      }
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        throw new Error('未检测到可用麦克风设备，请检查系统声音输入设置');
      }
      if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        throw new Error('麦克风正被其他应用占用或无法打开，请稍后重试');
      }
      throw new Error(
        err instanceof Error ? `无法启动麦克风录音：${err.message}` : '无法启动麦克风录音',
      );
    }
  }

  stop(): RecordedAudioResult {
    const elapsedMs = Math.max(0, Math.round(performance.now() - this.startedAt));
    const rawMerged = concatFloat32Chunks(this.chunks);
    const rate = this.sampleRate;
    this.cleanup();

    const downsampled = downsampleFloat32(rawMerged, rate, 16000);
    const metrics = analyzeAudioMetrics(downsampled, 16000);
    const wavBytes = encodeWav16BitMono(downsampled, 16000);

    return {
      wavBytes,
      durationMs: Math.max(metrics.durationMs, elapsedMs),
      rms: metrics.rms,
      peak: metrics.peak,
    };
  }

  cancel(): void {
    this.cleanup();
  }

  private cleanup(): void {
    this.recording = false;
    this.sessionToken += 1;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    try {
      this.silentGainNode?.disconnect();
      this.processorNode?.disconnect();
      this.analyserNode?.disconnect();
      this.sourceNode?.disconnect();
      if (this.audioCtx && this.audioCtx.state !== 'closed') {
        void this.audioCtx.close();
      }
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // Ignore audio teardown errors
    }
    this.silentGainNode = null;
    this.processorNode = null;
    this.analyserNode = null;
    this.sourceNode = null;
    this.audioCtx = null;
    this.stream = null;
    this.chunks = [];
  }
}
