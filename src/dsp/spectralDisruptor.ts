import { computeIstft, computeStft } from './fft';
import type { SpectralDisruptorConfig } from './types';

export interface SpectralDisruptorResult {
  output: Float32Array;
  binsDisrupted: number;
  peakCombNullDb: number;
  phaseDispersionRad: number;
}

/**
 * STFT-domain Spectral Disruptor supporting both:
 * - Creative Metal/industrial spectral manipulation (post-pipeline FX)
 * - Adversarial codec/phase stress injection (pre-pipeline training/restoration test)
 */
export function applySpectralDisruptor(
  input: Float32Array,
  sampleRate: number,
  config: SpectralDisruptorConfig,
  fftSize: 1024 | 2048 = 1024,
  overlapRatio: 0.5 | 0.75 = 0.75
): SpectralDisruptorResult {
  if (!config.enabled || config.mix <= 0.001 || input.length === 0) {
    return {
      output: new Float32Array(input),
      binsDisrupted: 0,
      peakCombNullDb: 0,
      phaseDispersionRad: 0,
    };
  }

  const hopSize =
    overlapRatio === 0.75
      ? Math.max(128, Math.floor(fftSize / 4))
      : Math.max(256, Math.floor(fftSize / 2));

  const stft = computeStft(input, fftSize, hopSize);
  const { numFrames, numBins, real, imag } = stft;
  const binHz = sampleRate / fftSize;

  const prevFreezeMag = new Float32Array(numBins);
  const frameMag = new Float32Array(numBins);
  const framePhase = new Float32Array(numBins);

  let binsDisrupted = 0;
  let minCombGain = 1.0;
  let phaseDiffSum = 0;
  let phaseCount = 0;

  // Deterministic pseudo-random helper for reproducible DSP runs
  let seed = 424242;
  const nextRand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  const shearBins = Math.round(config.binShear);
  const shearStartBin = Math.max(2, Math.round(700 / binHz));

  for (let f = 0; f < numFrames; f++) {
    const base = f * numBins;
    const tSec = (f * hopSize) / sampleRate;

    // Extract original polar coordinates for this frame
    for (let b = 0; b < numBins; b++) {
      const r = real[base + b];
      const im = imag[base + b];
      frameMag[b] = Math.hypot(r, im);
      framePhase[b] = Math.atan2(im, r);
    }

    // Rhythmic freeze gate (holds prior frame magnitude intermittently)
    const freezeTrigger =
      config.spectralFreeze > 0.02 &&
      f > 0 &&
      Math.sin(tSec * 2 * Math.PI * 3.5 + 0.4) > 1 - config.spectralFreeze * 1.45;

    // Comb sweep center frequency modulated cleanly in time
    const combPeriodBins = Math.max(3, 7 - config.combDepth * 3.5);
    const combSweepOffset = tSec * (2.8 + config.combDepth * 5.2);

    for (let b = 1; b < numBins - 1; b++) {
      const freq = b * binHz;
      const origMag = frameMag[b];
      const origPhase = framePhase[b];

      // 1. Harmonic Bin Shear (shifts bins above 700 Hz by shearBins)
      let targetMag = origMag;
      let targetPhase = origPhase;
      if (shearBins !== 0 && b >= shearStartBin) {
        const srcBin = Math.min(
          numBins - 2,
          Math.max(shearStartBin, b - shearBins)
        );
        targetMag = frameMag[srcBin];
        targetPhase = framePhase[srcBin];
        if (srcBin !== b) binsDisrupted++;
      }

      // 2. Spectral Freeze / Stutter
      if (freezeTrigger && freq > 160) {
        const freezeBlend = Math.min(0.92, config.spectralFreeze);
        targetMag =
          targetMag * (1 - freezeBlend) + prevFreezeMag[b] * freezeBlend;
        binsDisrupted++;
      }
      prevFreezeMag[b] =
        f === 0 ? origMag : prevFreezeMag[b] * 0.35 + origMag * 0.65;

      // 3. Sweeping Spectral Comb / Notch Teeth
      if (config.combDepth > 0.01 && freq > 220) {
        const combWave =
          0.5 +
          0.5 * Math.cos((2 * Math.PI * b) / combPeriodBins + combSweepOffset);
        const notchGain = 1 - config.combDepth * 0.88 * Math.pow(combWave, 2.2);
        if (notchGain < minCombGain) minCombGain = notchGain;
        targetMag *= notchGain;
        if (notchGain < 0.72) binsDisrupted++;
      }

      // 4. Shimmer / Chirp Artifact Injection (upper mids & highs)
      if (config.shimmerInject > 0.01 && freq > 1800 && freq < 13500) {
        const chirpGate =
          Math.sin(f * 0.92 + b * 1.41) > 0.32 ? 1.0 : 0.12;
        const burst =
          config.shimmerInject * chirpGate * (0.3 + 0.7 * nextRand()) * 1.1;
        targetMag += burst;
        if (chirpGate > 0.5) binsDisrupted++;
      }

      // 5. Dispersive Frequency-Dependent Phase Scatter
      if (config.phaseScatter > 0.01 && freq > 120) {
        const normF = b / numBins;
        const deltaPhi =
          config.phaseScatter *
          (2.6 * Math.sin(normF * 14.0 + tSec * 3.1) +
            1.4 * Math.cos(b * 0.45 - f * 0.25) +
            (nextRand() - 0.5) * 1.8 * config.phaseScatter);
        targetPhase += deltaPhi;
        phaseDiffSum += Math.abs(deltaPhi);
        phaseCount++;
      }

      // Complex dry/wet blend controlled by `mix`
      const wetR = targetMag * Math.cos(targetPhase);
      const wetIm = targetMag * Math.sin(targetPhase);
      const dryR = real[base + b];
      const dryIm = imag[base + b];

      real[base + b] = dryR * (1 - config.mix) + wetR * config.mix;
      imag[base + b] = dryIm * (1 - config.mix) + wetIm * config.mix;
    }
  }

  const disrupted = computeIstft(stft);
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) {
    // Soft saturate extreme comb/shear peaks gently to prevent harsh digital wrap
    const s = disrupted[i] ?? 0;
    output[i] = Math.abs(s) > 0.96 ? Math.tanh(s) : s;
  }

  const peakCombNullDb =
    minCombGain < 0.99 ? Math.max(-24, 20 * Math.log10(Math.max(minCombGain, 0.05))) : 0;

  return {
    output,
    binsDisrupted,
    peakCombNullDb,
    phaseDispersionRad: phaseCount > 0 ? phaseDiffSum / phaseCount : 0,
  };
}
