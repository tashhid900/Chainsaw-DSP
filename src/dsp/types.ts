export type ArchitectureMode = 'classic_masks' | 'neural_reconstruct';

export type MonitorMode = 'wet' | 'dry' | 'delta' | 'reference';

export type StemId = 'all' | 'vocals' | 'drums' | 'bass' | 'other';

export type PipelineStageId = 1 | 2 | 3 | 4 | 5 | 6;

export type TreatmentPresetId = 'metal_instrumental' | 'standard';

export type DisruptorPlacement = 'pre_pipeline' | 'post_pipeline';

export type DisruptorPresetId =
  | 'off'
  | 'djent_glitch'
  | 'codec_annihilator'
  | 'phase_vortex';

export interface SpectralDisruptorConfig {
  enabled: boolean;
  placement: DisruptorPlacement;
  preset: DisruptorPresetId;
  mix: number; // 0 - 1
  phaseScatter: number; // 0 - 1
  combDepth: number; // 0 - 1
  binShear: number; // -12 to +12 bins
  spectralFreeze: number; // 0 - 1
  shimmerInject: number; // 0 - 1
}

export const SPECTRAL_DISRUPTOR_PRESETS: Record<
  DisruptorPresetId,
  Omit<SpectralDisruptorConfig, 'placement'>
> = {
  off: {
    enabled: false,
    preset: 'off',
    mix: 0,
    phaseScatter: 0,
    combDepth: 0,
    binShear: 0,
    spectralFreeze: 0,
    shimmerInject: 0,
  },
  djent_glitch: {
    enabled: true,
    preset: 'djent_glitch',
    mix: 0.78,
    phaseScatter: 0.42,
    combDepth: 0.72,
    binShear: 3,
    spectralFreeze: 0.54,
    shimmerInject: 0.14,
  },
  codec_annihilator: {
    enabled: true,
    preset: 'codec_annihilator',
    mix: 0.9,
    phaseScatter: 0.85,
    combDepth: 0.35,
    binShear: 0,
    spectralFreeze: 0.18,
    shimmerInject: 0.76,
  },
  phase_vortex: {
    enabled: true,
    preset: 'phase_vortex',
    mix: 0.85,
    phaseScatter: 0.95,
    combDepth: 0.84,
    binShear: -2,
    spectralFreeze: 0.35,
    shimmerInject: 0.25,
  },
};

export const DEFAULT_DISRUPTOR_CONFIG: SpectralDisruptorConfig = {
  ...SPECTRAL_DISRUPTOR_PRESETS.off,
  placement: 'post_pipeline',
};

export interface PipelineConfig {
  architectureMode: ArchitectureMode;
  // Stage toggles (fixed order; bypassing skips processing at that stage's position)
  enableStage1DeclipDc: boolean;
  enableStage2StemSplit: boolean;
  enableStage3PhaseTransient: boolean;
  enableStage4ArtifactMask: boolean;
  enableStage5Resonance: boolean;
  enableStage6BweLimiter: boolean;

  // Stage 1: De-clip & DC/Sub cleanup
  declipThreshold: number; // 0.75 - 0.99 linear
  subSonicCutoffHz: number; // 18 - 55 Hz

  // Stage 3: Phase & Transient repair
  phaseAlignAmount: number; // 0 - 1
  drumTransientBoost: number; // 0 - 1

  // Stage 4: Adaptive Artifact Masking (Harmonic vs Percussive + Safety Cap)
  harmonicMaskStrength: number; // 0 - 1
  percussiveMaskStrength: number; // 0 - 1
  maxAttenuationCapDb: number; // 3 - 18 dB safety cap

  // Stage 5: Dynamic Resonance Suppression
  resonanceSensitivity: number; // 0 - 1
  resonanceCeilingDb: number; // 2 - 12 dB max notch

  // Stage 6: Bandwidth Extension & True-Peak Limiting
  bweStrength: number; // 0 - 1
  maxSynthesisCapDb: number; // 2 - 12 dB HF safety cap
  truePeakCeilingDb: number; // -3.0 to -0.1 dBTP

  // Practical pitfalls & windowing
  fftSize: 1024 | 2048;
  overlapRatio: 0.5 | 0.75;
  lufsMatchEnabled: boolean;

  // Spectral Disruptor (Stress Test / Creative FX)
  disruptor?: SpectralDisruptorConfig;
}

export const DEFAULT_PIPELINE_CONFIG: PipelineConfig = {
  architectureMode: 'classic_masks',
  enableStage1DeclipDc: true,
  enableStage2StemSplit: true,
  enableStage3PhaseTransient: true,
  enableStage4ArtifactMask: true,
  enableStage5Resonance: true,
  enableStage6BweLimiter: true,
  declipThreshold: 0.92,
  subSonicCutoffHz: 28,
  phaseAlignAmount: 0.65,
  drumTransientBoost: 0.55,
  harmonicMaskStrength: 0.62,
  percussiveMaskStrength: 0.44,
  maxAttenuationCapDb: 9.0,
  resonanceSensitivity: 0.58,
  resonanceCeilingDb: 6.0,
  bweStrength: 0.48,
  maxSynthesisCapDb: 6.0,
  truePeakCeilingDb: -1.0,
  fftSize: 1024,
  overlapRatio: 0.75,
  lufsMatchEnabled: true,
  disruptor: DEFAULT_DISRUPTOR_CONFIG,
};

export const METAL_INSTRUMENTAL_PIPELINE_CONFIG: PipelineConfig = {
  architectureMode: 'classic_masks',
  enableStage1DeclipDc: true,
  enableStage2StemSplit: true,
  enableStage3PhaseTransient: true,
  enableStage4ArtifactMask: true,
  enableStage5Resonance: true,
  enableStage6BweLimiter: true,
  declipThreshold: 0.88,
  subSonicCutoffHz: 34,
  phaseAlignAmount: 0.78,
  drumTransientBoost: 0.72,
  harmonicMaskStrength: 0.56,
  percussiveMaskStrength: 0.34,
  maxAttenuationCapDb: 7.5,
  resonanceSensitivity: 0.68,
  resonanceCeilingDb: 7.5,
  bweStrength: 0.44,
  maxSynthesisCapDb: 5.0,
  truePeakCeilingDb: -1.0,
  fftSize: 1024,
  overlapRatio: 0.75,
  lufsMatchEnabled: true,
  disruptor: DEFAULT_DISRUPTOR_CONFIG,
};

export interface StageDefinition {
  id: PipelineStageId;
  shortTitle: string;
  title: string;
  purpose: string;
  orderRationale: string;
  stemScope: string;
}

export const PIPELINE_STAGE_DEFINITIONS: StageDefinition[] = [
  {
    id: 1,
    shortTitle: 'De-clip & DC/Sub',
    title: '01. De-clip and DC/Sub Cleanup',
    purpose: 'Rebuild flattened waveform peaks via cubic Hermite interpolation and roll off sub-audible rumble.',
    orderRationale: 'Must run first so clipping harmonics and DC bias do not skew LUFS loudness or phase estimation.',
    stemScope: 'Full-mix pre-conditioning',
  },
  {
    id: 2,
    shortTitle: 'Source Separation',
    title: '02. Source Separation (4-Stem Split)',
    purpose: 'Decompose mix into Vocals, Drums, Bass, and Other using time-frequency Wiener ratio masks.',
    orderRationale: 'Separates harmonic ringing from transient drums so later stages never smear cymbals while cleaning vocals.',
    stemScope: 'Vocals · Drums · Bass · Other',
  },
  {
    id: 3,
    shortTitle: 'Phase & Transients',
    title: '03. Phase and Transient Repair',
    purpose: 'Realign frequency-dependent group-delay smear and restore punch on isolated drum transients.',
    orderRationale: 'Operates on isolated drum and harmonic stems before spectral masking locks in smeared energy.',
    stemScope: 'Drums (Transients) · Harmonic Phase',
  },
  {
    id: 4,
    shortTitle: 'Artifact Masking',
    title: '04. Adaptive Artifact Masking',
    purpose: 'Apply separate harmonic and percussive time-frequency ratio masks to strip metallic shimmer and watery tails.',
    orderRationale: 'Enforces per-band attenuation safety caps so sparse intros or solo vocals never turn hollow.',
    stemScope: 'Harmonic vs. Percussive Masks',
  },
  {
    id: 5,
    shortTitle: 'Resonance Taming',
    title: '05. Dynamic Resonance Suppression',
    purpose: 'Attenuate narrowband upper-mid and high-frequency spikes dynamically relative to local spectral envelope.',
    orderRationale: 'Tames residual whistling peaks without dulling steady musical tone like a static notch EQ.',
    stemScope: 'Vocals & Other (2 kHz – 14 kHz)',
  },
  {
    id: 6,
    shortTitle: 'BWE & Limiter',
    title: '06. Bandwidth Extension and True-Peak Limiting',
    purpose: 'Reconstruct rolled-off air harmonics above cutoff, then apply lookahead true-peak ceiling protection.',
    orderRationale: 'Runs strictly last because nonlinear harmonic synthesis and limiting bake earlier flaws permanently.',
    stemScope: 'Master Sum (> 9 kHz HF + Ceiling)',
  },
];

export interface StemBuffers {
  vocals: Float32Array;
  drums: Float32Array;
  bass: Float32Array;
  other: Float32Array;
}

export interface StemMetrics {
  id: Exclude<StemId, 'all'>;
  label: string;
  energySharePct: number;
  rmsDb: number;
  peakDb: number;
  transientRatio: number;
}

export interface BandMaskProfile {
  centerHz: number;
  label: string;
  avgAttenuationDb: number;
  avgSynthesisDb: number;
  capHitPct: number;
}

export interface StageTelemetry {
  stage1ClippedSamplesRepaired: number;
  stage1DcOffsetRemovedDb: number;
  stage2StemSumResidualDb: number;
  stage3PhaseCoherenceGainPct: number;
  stage3TransientCrestGainDb: number;
  stage4MeanMaskAttenuationDb: number;
  stage4CapEngagements: number;
  stage5ResonancesSuppressed: number;
  stage5PeakNotchDb: number;
  stage6BweHfGainDb: number;
  stage6LimiterMaxGrDb: number;
  disruptorBinsAffected?: number;
  disruptorCombNullDb?: number;
  disruptorPhaseDispersionRad?: number;
}

export interface SignalMetrics {
  lufs: number;
  truePeakDb: number;
  rmsDb: number;
  crestFactorDb: number;
  spectralRolloffHz: number;
  snrVsCleanDb: number | null;
  lsdVsCleanDb: number | null;
}

export interface SpectrogramSnapshot {
  frames: number;
  bins: number;
  sampleRate: number;
  durationSec: number;
  dryDb: Float32Array; // frames * bins
  wetDb: Float32Array; // frames * bins
  deltaDb: Float32Array; // frames * bins
  maskGainDb: Float32Array; // frames * bins
}

export interface StemChannels {
  vocals: Float32Array[];
  drums: Float32Array[];
  bass: Float32Array[];
  other: Float32Array[];
}

export interface PipelineResult {
  sampleRate: number;
  channelCount: number;
  durationSec: number;
  processingTimeMs: number;
  chunkCount: number;
  dry: Float32Array;
  wet: Float32Array;
  wetMatched: Float32Array;
  delta: Float32Array;
  dryChannels: Float32Array[];
  wetChannels: Float32Array[];
  wetMatchedChannels: Float32Array[];
  deltaChannels: Float32Array[];
  cleanReference: Float32Array | null;
  stems: StemBuffers;
  stemChannels: StemChannels;
  stemMetrics: StemMetrics[];
  bandProfiles: BandMaskProfile[];
  stageTelemetry: StageTelemetry;
  dryMetrics: SignalMetrics;
  wetMetrics: SignalMetrics;
  wetMatchedMetrics: SignalMetrics;
  deltaMetrics: SignalMetrics;
  lufsMatchGainDb: number;
  olaSeamMaxErrorDb: number;
  spectrogram: SpectrogramSnapshot;
}

export interface SyntheticTrackSpec {
  id: string;
  title: string;
  subtitle: string;
  genre: 'general' | 'metal_instrumental';
  bpm?: number;
  tuning?: string;
  flawSummary: string;
  durationSec: number;
  sampleRate: number;
  degradation: {
    clipDrive: number;
    dcOffset: number;
    rumbleLevel: number;
    phaseSmearAmount: number;
    codecShimmerLevel: number;
    resonanceFreqHz: number;
    resonanceGainDb: number;
    bandLimitHz: number;
    sparseIntroSec: number;
  };
}
