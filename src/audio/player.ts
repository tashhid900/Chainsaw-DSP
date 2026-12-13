import type { MonitorMode, PipelineResult, StemId } from '../dsp/types';

/**
 * Sample-accurate multi-bus stereo/mono Web Audio player.
 * Runs Dry, Wet, Delta, Clean Reference, and 4 Stems in parallel gain-controlled buses
 * so A/B bypass, Delta solo, and Stem solo switch instantaneously with zero phase drift.
 */
export class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private busGains: Map<string, GainNode> = new Map();
  private masterGain: GainNode | null = null;

  private isPlaying = false;
  private startCtxTime = 0;
  private offsetSec = 0;
  private durationSec = 0;

  private activeMonitor: MonitorMode = 'wet';
  private activeStem: StemId = 'all';
  private lufsMatched = true;
  private deltaBoostDb = 0;

  private pendingResult: PipelineResult | null = null;
  private buffers: Record<string, AudioBuffer> = {};

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private toAudioBuffer(
    ctx: AudioContext,
    channels: Float32Array[],
    sampleRate: number
  ): AudioBuffer {
    const chCount = Math.max(1, channels.length);
    const len = channels[0]?.length ?? 1;
    const buf = ctx.createBuffer(chCount, len, sampleRate);
    for (let ch = 0; ch < chCount; ch++) {
      buf.copyToChannel(new Float32Array(channels[ch]), ch);
    }
    return buf;
  }

  private buildBuffers(ctx: AudioContext, result: PipelineResult, lufsMatched: boolean): void {
    this.buffers = {
      dry: this.toAudioBuffer(ctx, result.dryChannels, result.sampleRate),
      wet: this.toAudioBuffer(
        ctx,
        lufsMatched ? result.wetMatchedChannels : result.wetChannels,
        result.sampleRate
      ),
      delta: this.toAudioBuffer(ctx, result.deltaChannels, result.sampleRate),
      vocals: this.toAudioBuffer(ctx, result.stemChannels.vocals, result.sampleRate),
      drums: this.toAudioBuffer(ctx, result.stemChannels.drums, result.sampleRate),
      bass: this.toAudioBuffer(ctx, result.stemChannels.bass, result.sampleRate),
      other: this.toAudioBuffer(ctx, result.stemChannels.other, result.sampleRate),
    };

    if (result.cleanReference) {
      this.buffers.reference = this.toAudioBuffer(
        ctx,
        [result.cleanReference],
        result.sampleRate
      );
    }
  }

  loadResult(result: PipelineResult, lufsMatched: boolean): void {
    const wasPlaying = this.isPlaying;
    const currentPos = this.getCurrentTime();
    this.stopSources();

    this.pendingResult = result;
    this.durationSec = result.durationSec;
    this.lufsMatched = lufsMatched;
    this.offsetSec = Math.min(currentPos, Math.max(0, result.durationSec - 0.05));

    if (typeof window === 'undefined') return;
    if (this.ctx) {
      this.buildBuffers(this.ctx, result, lufsMatched);
    }

    if (wasPlaying) {
      this.play(this.offsetSec);
    }
  }

  setRouting(
    monitor: MonitorMode,
    stem: StemId,
    lufsMatched: boolean,
    result: PipelineResult | null,
    deltaBoostDb = 0
  ): void {
    const lufsChanged = this.lufsMatched !== lufsMatched;
    this.activeMonitor = monitor;
    this.activeStem = stem;
    this.lufsMatched = lufsMatched;
    this.deltaBoostDb = deltaBoostDb;

    if (lufsChanged && result && this.ctx) {
      this.loadResult(result, lufsMatched);
      return;
    }

    this.applyGains();
  }

  private applyGains(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    const targetBus =
      this.activeStem !== 'all' ? this.activeStem : this.activeMonitor;

    for (const [key, gainNode] of this.busGains.entries()) {
      let target = key === targetBus ? 1 : 0;
      if (key === 'delta' && target > 0) {
        target = Math.pow(10, this.deltaBoostDb / 20);
      }
      gainNode.gain.setTargetAtTime(target, now, 0.012);
    }
  }

  play(fromSec?: number): void {
    const ctx = this.ensureContext();
    if (this.pendingResult && Object.keys(this.buffers).length === 0) {
      this.buildBuffers(ctx, this.pendingResult, this.lufsMatched);
    }
    if (Object.keys(this.buffers).length === 0) return;

    this.stopSources();
    const startOffset =
      typeof fromSec === 'number'
        ? Math.max(0, Math.min(this.durationSec, fromSec))
        : this.offsetSec;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.92;
    this.masterGain.connect(ctx.destination);

    this.busGains.clear();
    this.sources = [];

    const now = ctx.currentTime + 0.02;
    for (const [key, buf] of Object.entries(this.buffers)) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = buf.duration;

      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(this.masterGain);

      src.start(now, startOffset % buf.duration);
      this.sources.push(src);
      this.busGains.set(key, gain);
    }

    this.startCtxTime = now - startOffset;
    this.isPlaying = true;
    this.applyGains();
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.offsetSec = this.getCurrentTime();
    this.stopSources();
    this.isPlaying = false;
  }

  seek(sec: number): void {
    const clamped = Math.max(0, Math.min(this.durationSec, sec));
    this.offsetSec = clamped;
    if (this.isPlaying) {
      this.play(clamped);
    }
  }

  getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx || this.durationSec <= 0) {
      return this.offsetSec;
    }
    const elapsed = this.ctx.currentTime - this.startCtxTime;
    return ((elapsed % this.durationSec) + this.durationSec) % this.durationSec;
  }

  getPlaying(): boolean {
    return this.isPlaying;
  }

  private stopSources(): void {
    for (const src of this.sources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped source
      }
    }
    this.sources = [];
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }
  }

  dispose(): void {
    this.stopSources();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

/**
 * Decodes an uploaded WAV/MP3/FLAC/OGG/M4A file in full (no duration truncation),
 * preserving stereo (2ch) or mono (1ch) channel data at the file's native sample rate.
 */
export async function decodeFullAudioFile(file: File): Promise<{
  channels: Float32Array[];
  sampleRate: number;
  durationSec: number;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const numCh = Math.min(2, Math.max(1, decoded.numberOfChannels));
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < numCh; ch++) {
      channels.push(new Float32Array(decoded.getChannelData(ch)));
    }
    return {
      channels,
      sampleRate: decoded.sampleRate,
      durationSec: decoded.duration,
    };
  } finally {
    await ctx.close();
  }
}
