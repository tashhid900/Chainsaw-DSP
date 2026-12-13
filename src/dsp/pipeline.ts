import {
  computeIstft,
  computeStft,
  measureOlaSeamErrorDb,
  type StftData,
} from './fft';
import {
  analyzeSignalMetrics,
  computeIntegratedLufs,
  computeRmsDb,
  computeTruePeakDb,
  dbToLinear,
  linearToDb,
} from './metrics';
import { applySpectralDisruptor } from './spectralDisruptor';
import type {
  BandMaskProfile,
  PipelineConfig,
  PipelineResult,
  SpectrogramSnapshot,
  StageTelemetry,
  StemBuffers,
  StemMetrics,
} from './types';

function cloneStft(src: StftData): StftData {
  return {
    fftSize: src.fftSize,
    hopSize: src.hopSize,
    numBins: src.numBins,
    numFrames: src.numFrames,
    originalLength: src.originalLength,
    real: new Float32Array(src.real),
    imag: new Float32Array(src.imag),
  };
}

/**
 * STAGE 1: De-clip and DC / Sub-audible cleanup.
 * - Detects flat-topped clipped runs on raw waveform and reconstructs peaks via cubic Hermite interpolation.
 * - Removes DC bias and applies 2nd-order Butterworth HPF at `subSonicCutoffHz`.
 */
export function runStage1DeclipAndDcCleanup(
  input: Float32Array,
  sampleRate: number,
  threshold: number,
  subSonicCutoffHz: number
): {
  output: Float32Array;
  clippedRepaired: number;
  dcRemovedDb: number;
} {
  const n = input.length;
  const declipped = new Float32Array(input);
  const out = new Float32Array(n);
  if (n === 0) {
    return { output: out, clippedRepaired: 0, dcRemovedDb: -120 };
  }

  // Detect clipped peak runs (consecutive samples stuck at flat rail)
  let maxPos = 0;
  let minNeg = 0;
  for (let i = 0; i < n; i++) {
    if (declipped[i] > maxPos) maxPos = declipped[i];
    if (declipped[i] < minNeg) minNeg = declipped[i];
  }
  const posClipRail = Math.min(threshold, Math.max(0.55, maxPos * 0.985));
  const negClipRail = Math.min(threshold, Math.max(0.55, Math.abs(minNeg) * 0.985));

  let clippedRepaired = 0;
  let i = 2;
  while (i < n - 3) {
    const s = declipped[i];
    const sign = s >= 0 ? 1 : -1;
    const rail = sign > 0 ? posClipRail : negClipRail;
    const diffNext = Math.abs(declipped[i + 1] - s);

    if (Math.abs(s) >= rail && diffNext < 0.008) {
      let start = i;
      while (
        start > 2 &&
        Math.abs(declipped[start - 1]) >= rail * 0.97 &&
        declipped[start - 1] * sign > 0
      ) {
        start--;
      }
      let end = i;
      while (
        end < n - 3 &&
        Math.abs(declipped[end + 1]) >= rail * 0.97 &&
        declipped[end + 1] * sign > 0
      ) {
        end++;
      }

      const runLen = end - start + 1;
      if (runLen >= 2 && runLen <= 48) {
        const yLeft = declipped[start - 1];
        const yRight = declipped[end + 1];
        const slopeLeft = declipped[start - 1] - declipped[start - 2];
        const slopeRight = declipped[end + 2] - declipped[end + 1];

        for (let k = 0; k < runLen; k++) {
          const u = (k + 1) / (runLen + 1);
          const u2 = u * u;
          const u3 = u2 * u;
          const h00 = 2 * u3 - 3 * u2 + 1;
          const h10 = u3 - 2 * u2 + u;
          const h01 = -2 * u3 + 3 * u2;
          const h11 = u3 - u2;
          const span = runLen + 1;
          const interp =
            h00 * yLeft +
            h10 * slopeLeft * span * 0.65 +
            h01 * yRight +
            h11 * slopeRight * span * 0.65;

          declipped[start + k] =
            sign > 0
              ? Math.max(declipped[start + k], interp)
              : Math.min(declipped[start + k], interp);
        }
        clippedRepaired += runLen;
        i = end + 2;
        continue;
      }
    }
    i++;
  }

  // Measure DC offset after symmetric peak restoration
  let mean = 0;
  for (let idx = 0; idx < n; idx++) mean += declipped[idx];
  mean /= n;
  const dcRemovedDb = linearToDb(Math.abs(mean));

  // Subtract DC and apply 2nd-order Butterworth high-pass filter
  const w0 = (2 * Math.PI * subSonicCutoffHz) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / Math.SQRT2;
  const a0 = 1 + alpha;
  const b0 = (1 + cosW0) / 2 / a0;
  const b1 = -(1 + cosW0) / a0;
  const b2 = (1 + cosW0) / 2 / a0;
  const a1 = (-2 * cosW0) / a0;
  const a2 = (1 - alpha) / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let idx = 0; idx < n; idx++) {
    const x0 = declipped[idx] - mean;
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[idx] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }

  return { output: out, clippedRepaired, dcRemovedDb };
}

/**
 * Computes time-frequency Harmonic-Percussive masks (HPSS median approximation)
 * and splits STFT into Vocals, Drums, Bass, and Other soft Wiener ratio masks
 * whose sum strictly equals 1.0 in every bin.
 */
function computeStemMasks(
  stft: StftData,
  sampleRate: number
): {
  mVocals: Float32Array;
  mDrums: Float32Array;
  mBass: Float32Array;
  mOther: Float32Array;
  harmonicRatio: Float32Array;
  percussiveRatio: Float32Array;
} {
  const { numFrames, numBins, fftSize, real, imag } = stft;
  const total = numFrames * numBins;
  const mag = new Float32Array(total);
  for (let idx = 0; idx < total; idx++) {
    mag[idx] = Math.hypot(real[idx], imag[idx]);
  }

  const mVocals = new Float32Array(total);
  const mDrums = new Float32Array(total);
  const mBass = new Float32Array(total);
  const mOther = new Float32Array(total);
  const harmonicRatio = new Float32Array(total);
  const percussiveRatio = new Float32Array(total);

  const binHz = sampleRate / fftSize;

  for (let f = 0; f < numFrames; f++) {
    const fPrev = Math.max(0, f - 1);
    const fPrev2 = Math.max(0, f - 2);
    const fNext = Math.min(numFrames - 1, f + 1);
    const fNext2 = Math.min(numFrames - 1, f + 2);

    for (let b = 0; b < numBins; b++) {
      const idx = f * numBins + b;
      const freq = b * binHz;

      // Temporal smoothing (harmonic continuity across frames)
      const hEst =
        (mag[fPrev2 * numBins + b] +
          mag[fPrev * numBins + b] +
          mag[idx] +
          mag[fNext * numBins + b] +
          mag[fNext2 * numBins + b]) *
        0.2;

      // Frequency-axis smoothing (percussive broadband impulse continuity)
      const bM2 = Math.max(0, b - 2);
      const bM1 = Math.max(0, b - 1);
      const bP1 = Math.min(numBins - 1, b + 1);
      const bP2 = Math.min(numBins - 1, b + 2);
      const pEst =
        (mag[f * numBins + bM2] +
          mag[f * numBins + bM1] +
          mag[idx] +
          mag[f * numBins + bP1] +
          mag[f * numBins + bP2]) *
        0.2;

      const hPow = hEst * hEst + 1e-12;
      const pPow = pEst * pEst + 1e-12;
      const hRatio = hPow / (hPow + pPow);
      const pRatio = 1 - hRatio;

      harmonicRatio[idx] = hRatio;
      percussiveRatio[idx] = pRatio;

      // Sub/bass prior (< 220 Hz weighted)
      const bassPrior =
        freq < 180 ? 1.0 : freq < 320 ? Math.max(0, 1 - (freq - 180) / 140) : 0;

      // Vocal formant band prior (220 Hz - 4.8 kHz harmonic focus)
      let vocalPrior = 0;
      if (freq >= 180 && freq <= 5500) {
        const lowTaper = Math.min(1, (freq - 180) / 140);
        const highTaper = freq > 3600 ? Math.max(0.25, 1 - (freq - 3600) / 2400) : 1;
        vocalPrior = lowTaper * highTaper;
      }

      // Raw weights for 4-stem Wiener partition
      const wBass = bassPrior * (0.78 * hRatio + 0.22 * pRatio);
      const wDrums = pRatio * (freq < 120 ? 0.65 : 1.05);
      const wVocals = vocalPrior * Math.pow(hRatio, 1.35) * 0.95;
      const wOther = (1 - bassPrior * 0.8) * hRatio * 0.42 + 0.04;

      const sumW = wBass + wDrums + wVocals + wOther + 1e-12;
      mBass[idx] = wBass / sumW;
      mDrums[idx] = wDrums / sumW;
      mVocals[idx] = wVocals / sumW;
      mOther[idx] = wOther / sumW;
    }
  }

  return { mVocals, mDrums, mBass, mOther, harmonicRatio, percussiveRatio };
}

function applyMaskToStft(base: StftData, mask: Float32Array): StftData {
  const out = cloneStft(base);
  const len = out.real.length;
  for (let i = 0; i < len; i++) {
    const m = mask[i];
    out.real[i] *= m;
    out.imag[i] *= m;
  }
  return out;
}

/**
 * Executes the complete fixed-order 6-stage restoration pipeline.
 */
export function runRestorationPipeline(
  inputSignal: Float32Array,
  sampleRate: number,
  config: PipelineConfig,
  cleanReference: Float32Array | null = null
): PipelineResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const n = inputSignal.length;
  const hopSize = Math.round(config.fftSize * (1 - config.overlapRatio));

  // Ensure dry input reference is clean copy; optionally inject pre-pipeline Spectral Disruptor
  let dry: Float32Array = new Float32Array(inputSignal);
  let disruptorBinsAffected = 0;
  let disruptorCombNullDb = 0;
  let disruptorPhaseDispersionRad = 0;

  if (config.disruptor?.enabled && config.disruptor.placement === 'pre_pipeline') {
    const preDisrupt = applySpectralDisruptor(
      dry,
      sampleRate,
      config.disruptor,
      config.fftSize,
      config.overlapRatio
    );
    dry = preDisrupt.output;
    disruptorBinsAffected = preDisrupt.binsDisrupted;
    disruptorCombNullDb = preDisrupt.peakCombNullDb;
    disruptorPhaseDispersionRad = preDisrupt.phaseDispersionRad;
  }

  // Measure OLA seam diagnostic on current FFT/hop config
  const probeLen = Math.min(n, config.fftSize * 4);
  const olaSeamMaxErrorDb =
    probeLen > 0
      ? measureOlaSeamErrorDb(dry.subarray(0, probeLen), config.fftSize, hopSize)
      : -120;

  // =========================================================================
  // STAGE 1: De-clip & DC/Sub Cleanup
  // =========================================================================
  let stage1Out: Float32Array = dry;
  let clippedRepaired = 0;
  let dcRemovedDb = -120;

  if (config.enableStage1DeclipDc) {
    const res1 = runStage1DeclipAndDcCleanup(
      dry,
      sampleRate,
      config.declipThreshold,
      config.subSonicCutoffHz
    );
    stage1Out = res1.output;
    clippedRepaired = res1.clippedRepaired;
    dcRemovedDb = res1.dcRemovedDb;
  }

  // Forward STFT after Stage 1
  const stftBase = computeStft(stage1Out, config.fftSize, hopSize);
  const { numFrames, numBins, fftSize } = stftBase;
  const binHz = sampleRate / fftSize;
  const totalBins = numFrames * numBins;

  // =========================================================================
  // STAGE 2: Source Separation (Vocals, Drums, Bass, Other)
  // =========================================================================
  const masks = computeStemMasks(stftBase, sampleRate);
  const stftVocals = applyMaskToStft(stftBase, masks.mVocals);
  const stftDrums = applyMaskToStft(stftBase, masks.mDrums);
  const stftBass = applyMaskToStft(stftBase, masks.mBass);
  const stftOther = applyMaskToStft(stftBase, masks.mOther);

  const stemVocals = computeIstft(stftVocals);
  const stemDrums = computeIstft(stftDrums);
  const stemBass = computeIstft(stftBass);
  const stemOther = computeIstft(stftOther);

  // Check stem partition reconstruction residual
  let sumErrSq = 0;
  let stage1Sq = 0;
  for (let i = 0; i < n; i++) {
    const recon = stemVocals[i] + stemDrums[i] + stemBass[i] + stemOther[i];
    const diff = stage1Out[i] - recon;
    sumErrSq += diff * diff;
    stage1Sq += stage1Out[i] * stage1Out[i];
  }
  const stage2StemSumResidualDb =
    10 * Math.log10(Math.max(sumErrSq, 1e-14) / Math.max(stage1Sq, 1e-12));

  // If Stage 2 is bypassed, route unified mix masks cleanly while still exposing stems for inspection
  const activeVocals = config.enableStage2StemSplit ? stftVocals : cloneStft(stftBase);
  const activeDrums = config.enableStage2StemSplit ? stftDrums : cloneStft(stftBase);
  const activeBass = config.enableStage2StemSplit ? stftBass : cloneStft(stftBase);
  const activeOther = config.enableStage2StemSplit ? stftOther : cloneStft(stftBase);

  // =========================================================================
  // STAGE 3: Phase and Transient Repair (isolated Drums & Harmonic phase)
  // =========================================================================
  let phaseCoherenceGainPct = 0;
  let transientCrestGainDb = 0;

  if (config.enableStage3PhaseTransient) {
    // 3A. Phase realignment across frames on Vocals & Other (reduce dispersive group delay smear)
    const alignStrength = config.phaseAlignAmount * (config.architectureMode === 'neural_reconstruct' ? 1.15 : 0.9);
    let coherenceAccum = 0;
    let coherenceCount = 0;

    for (const targetStft of config.enableStage2StemSplit
      ? [activeVocals, activeOther]
      : [activeVocals]) {
      for (let f = 1; f < numFrames; f++) {
        const base = f * numBins;
        const prevBase = (f - 1) * numBins;
        for (let b = 2; b < numBins - 1; b++) {
          const r = targetStft.real[base + b];
          const im = targetStft.imag[base + b];
          const mag = Math.hypot(r, im);
          if (mag < 1e-6) continue;

          // Expected phase advance per hop: 2 * pi * b * hopSize / fftSize
          const expectedAdvance = (2 * Math.PI * b * hopSize) / fftSize;
          const prevPhase = Math.atan2(targetStft.imag[prevBase + b], targetStft.real[prevBase + b]);
          const curPhase = Math.atan2(im, r);

          // Local group-delay consistency check vs neighboring bin
          const predictedPhase = prevPhase + expectedAdvance;
          let delta = predictedPhase - curPhase;
          while (delta > Math.PI) delta -= 2 * Math.PI;
          while (delta < -Math.PI) delta += 2 * Math.PI;

          // Pull stray dispersive phase offsets toward coherent inter-frame trajectory
          const freqNorm = b / numBins;
          const correction = delta * alignStrength * 0.28 * Math.min(1, freqNorm * 2.2);
          const newPhase = curPhase + correction;
          targetStft.real[base + b] = mag * Math.cos(newPhase);
          targetStft.imag[base + b] = mag * Math.sin(newPhase);

          coherenceAccum += Math.abs(correction);
          coherenceCount++;
        }
      }
    }
    phaseCoherenceGainPct =
      coherenceCount > 0 ? Math.min(48, (coherenceAccum / coherenceCount) * 85) : 0;

    // 3B. Transient attack restoration on isolated Drum stem (time-domain onset boost)
    if (config.enableStage2StemSplit && config.drumTransientBoost > 0) {
      const drumTime = computeIstft(activeDrums);
      const beforeCrest = computeTruePeakDb(drumTime) - computeRmsDb(drumTime);
      let fastEnv = 0;
      let slowEnv = 0;
      const fastCoeff = Math.exp(-1 / (0.002 * sampleRate));
      const slowCoeff = Math.exp(-1 / (0.045 * sampleRate));
      const boostScale = config.drumTransientBoost * 1.35;

      for (let i = 0; i < drumTime.length; i++) {
        const absS = Math.abs(drumTime[i]);
        fastEnv = fastCoeff * fastEnv + (1 - fastCoeff) * absS;
        slowEnv = slowCoeff * slowEnv + (1 - slowCoeff) * absS;
        const transientDelta = Math.max(0, fastEnv - slowEnv * 1.15);
        const gain = Math.min(2.2, 1 + (transientDelta / (slowEnv + 0.015)) * boostScale);
        drumTime[i] *= gain;
      }
      const afterCrest = computeTruePeakDb(drumTime) - computeRmsDb(drumTime);
      transientCrestGainDb = Math.max(0, afterCrest - beforeCrest);
      const repairedDrums = computeStft(drumTime, fftSize, hopSize);
      activeDrums.real.set(repairedDrums.real);
      activeDrums.imag.set(repairedDrums.imag);
    }
  }

  // Recombine stems after Stage 3 for unified spectral masking & safety tracking,
  // while keeping harmonic vs percussive ratio separation for Stage 4 rules
  const workingStft = cloneStft(activeVocals);
  if (config.enableStage2StemSplit) {
    for (let i = 0; i < totalBins; i++) {
      workingStft.real[i] =
        activeVocals.real[i] +
        activeDrums.real[i] +
        activeBass.real[i] +
        activeOther.real[i];
      workingStft.imag[i] =
        activeVocals.imag[i] +
        activeDrums.imag[i] +
        activeBass.imag[i] +
        activeOther.imag[i];
    }
  }

  // Track spectral mask gain (linear) for spectrogram visualization & band safety caps
  const maskGainLinear = new Float32Array(totalBins);
  maskGainLinear.fill(1.0);

  // =========================================================================
  // STAGE 4: Adaptive Artifact Masking (Harmonic vs Percussive + Safety Caps)
  // =========================================================================
  let stage4MeanAttenDb = 0;
  let stage4CapEngagements = 0;

  if (config.enableStage4ArtifactMask) {
    const minGainCap = dbToLinear(-config.maxAttenuationCapDb);
    const modeBoost = config.architectureMode === 'neural_reconstruct' ? 1.28 : 1.0;

    // Estimate per-bin noise/shimmer floor from quietest 25% of frames
    const binFloors = new Float32Array(numBins);
    const frameMags = new Float32Array(numFrames);
    for (let b = 0; b < numBins; b++) {
      for (let f = 0; f < numFrames; f++) {
        const idx = f * numBins + b;
        frameMags[f] = Math.hypot(workingStft.real[idx], workingStft.imag[idx]);
      }
      const sorted = Float32Array.from(frameMags).sort();
      const qIdx = Math.floor(numFrames * 0.25);
      binFloors[b] = sorted[qIdx] + 1e-7;
    }

    let attenDbSum = 0;
    let attenCount = 0;

    for (let f = 0; f < numFrames; f++) {
      const fPrev = Math.max(0, f - 1);
      const fNext = Math.min(numFrames - 1, f + 1);

      for (let b = 2; b < numBins; b++) {
        const idx = f * numBins + b;
        const freq = b * binHz;
        const r = workingStft.real[idx];
        const im = workingStft.imag[idx];
        const mag = Math.hypot(r, im);

        // Local spectral neighborhood smoothness check (chirps/musical noise flicker rapidly in time & freq)
        const prevMag = Math.hypot(
          workingStft.real[fPrev * numBins + b],
          workingStft.imag[fPrev * numBins + b]
        );
        const nextMag = Math.hypot(
          workingStft.real[fNext * numBins + b],
          workingStft.imag[fNext * numBins + b]
        );
        const tempMean = (prevMag + mag + nextMag) / 3 + 1e-7;
        const temporalJitter = Math.abs(mag - tempMean) / tempMean;

        // Separate rules for harmonic vs percussive components
        const hRatio = masks.harmonicRatio[idx];
        const pRatio = masks.percussiveRatio[idx];
        const sensitivity =
          (hRatio * config.harmonicMaskStrength +
            pRatio * config.percussiveMaskStrength) *
          modeBoost;

        // Shimmer / watery tail activity mostly above 1.2 kHz
        const bandWeight = freq > 1200 ? Math.min(1, (freq - 1200) / 1400) : 0.15;
        const snrMargin = mag / binFloors[b];
        const artifactLikelihood =
          bandWeight *
          sensitivity *
          (temporalJitter * 0.72 + (snrMargin < 2.8 ? (2.8 - snrMargin) * 0.22 : 0));

        let gain = Math.max(0.08, 1 - Math.min(0.92, artifactLikelihood));

        // Enforce per-band safety cap so sparse intros never turn hollow
        if (gain < minGainCap) {
          gain = minGainCap;
          stage4CapEngagements++;
        }

        workingStft.real[idx] *= gain;
        workingStft.imag[idx] *= gain;
        maskGainLinear[idx] *= gain;

        attenDbSum += -linearToDb(gain);
        attenCount++;
      }
    }

    stage4MeanAttenDb = attenCount > 0 ? attenDbSum / attenCount : 0;
  }

  // =========================================================================
  // STAGE 5: Dynamic Resonance Suppression (Upper Mids & Highs)
  // =========================================================================
  let resonancesSuppressed = 0;
  let peakNotchDb = 0;

  if (config.enableStage5Resonance && config.resonanceSensitivity > 0) {
    const startBin = Math.max(3, Math.round(1600 / binHz));
    const endBin = Math.min(numBins - 4, Math.round(14500 / binHz));
    const minResGain = dbToLinear(-config.resonanceCeilingDb);

    // Compute smoothed time-averaged magnitude to detect steady vs whistling narrowband spikes
    const avgMag = new Float32Array(numBins);
    for (let f = 0; f < numFrames; f++) {
      const base = f * numBins;
      for (let b = startBin; b <= endBin; b++) {
        avgMag[b] += Math.hypot(workingStft.real[base + b], workingStft.imag[base + b]);
      }
    }
    for (let b = startBin; b <= endBin; b++) {
      avgMag[b] /= Math.max(1, numFrames);
    }

    for (let b = startBin; b <= endBin; b++) {
      // Wide local spectral envelope (+/- 5 bins excluding immediate neighbor +/-1)
      let neighborSum = 0;
      let neighborCount = 0;
      for (let k = -5; k <= 5; k++) {
        if (Math.abs(k) <= 1) continue;
        const nb = b + k;
        if (nb >= 1 && nb < numBins) {
          neighborSum += avgMag[nb];
          neighborCount++;
        }
      }
      const localEnv = neighborSum / Math.max(1, neighborCount) + 1e-7;
      const prominenceRatio = avgMag[b] / localEnv;

      // Narrowband spike threshold scaled by sensitivity
      const thresholdRatio = 2.0 - config.resonanceSensitivity * 0.85;
      if (prominenceRatio > thresholdRatio) {
        resonancesSuppressed++;
        for (let f = 0; f < numFrames; f++) {
          const idx = f * numBins + b;
          const frameMag = Math.hypot(workingStft.real[idx], workingStft.imag[idx]);
          // Dynamic suppression only when frame energy exceeds local envelope
          const excess = frameMag / localEnv;
          if (excess > thresholdRatio) {
            const targetGain = Math.max(
              minResGain,
              thresholdRatio / Math.max(excess, 1e-6)
            );
            const notchDb = -linearToDb(targetGain);
            if (notchDb > peakNotchDb) peakNotchDb = notchDb;
            workingStft.real[idx] *= targetGain;
            workingStft.imag[idx] *= targetGain;
            maskGainLinear[idx] *= targetGain;
          }
        }
      }
    }
  }

  // =========================================================================
  // STAGE 6: Bandwidth Extension & True-Peak Limiting
  // =========================================================================
  let bweHfGainDb = 0;
  let limiterMaxGrDb = 0;

  // 6A. Spectral Bandwidth Extension (reconstruct rolled-off HF detail last)
  if (config.enableStage6BweLimiter && config.bweStrength > 0) {
    const modeMultiplier = config.architectureMode === 'neural_reconstruct' ? 1.55 : 0.95;
    const maxSynLinear = dbToLinear(config.maxSynthesisCapDb);

    // Detect roll-off bin dynamically
    let totalPow = 0;
    const binPow = new Float64Array(numBins);
    for (let f = 0; f < numFrames; f++) {
      const base = f * numBins;
      for (let b = 1; b < numBins; b++) {
        const r = workingStft.real[base + b];
        const im = workingStft.imag[base + b];
        const p = r * r + im * im;
        binPow[b] += p;
        totalPow += p;
      }
    }

    let cutoffHz = 10500;
    let cum = 0;
    for (let b = 1; b < numBins; b++) {
      cum += binPow[b];
      if (cum >= totalPow * 0.94) {
        cutoffHz = Math.max(7000, Math.min(13500, b * binHz));
        break;
      }
    }

    const startHfBin = Math.max(16, Math.round(cutoffHz / binHz));
    let hfPreSum = 0;
    let hfPostSum = 0;

    for (let f = 0; f < numFrames; f++) {
      const base = f * numBins;
      for (let b = startHfBin; b < numBins - 1; b++) {
        const srcBin = Math.max(4, Math.floor(b * 0.5));
        const srcIdx = base + srcBin;
        const dstIdx = base + b;

        const srcMag = Math.hypot(workingStft.real[srcIdx], workingStft.imag[srcIdx]);
        const dstR = workingStft.real[dstIdx];
        const dstIm = workingStft.imag[dstIdx];
        const dstMag = Math.hypot(dstR, dstIm);
        const dstPhase = Math.atan2(dstIm, dstR);

        hfPreSum += dstMag;

        // Synthesize missing harmonic mirror scaled by BWE strength & capped by maxSynthesisCapDb
        const rolloffTaper = Math.min(1, (b - startHfBin) / 14);
        const synthRaw =
          srcMag * 0.24 * config.bweStrength * modeMultiplier * rolloffTaper;
        const maxAllowedMag = Math.max(dstMag * maxSynLinear, synthRaw * 0.85);
        const newMag = Math.min(
          dstMag + synthRaw,
          Math.max(dstMag, maxAllowedMag)
        );
        // Apply strict dB synthesis cap relative to source harmonic energy
        const cappedGain =
          dstMag > 1e-5
            ? Math.min(maxSynLinear, newMag / dstMag)
            : Math.min(maxSynLinear, 1 + config.bweStrength * modeMultiplier);

        const finalMag = dstMag > 1e-5 ? dstMag * cappedGain : newMag;
        // Use source harmonic phase shifted coherently when HF bin is silent
        const phaseToUse =
          dstMag > 1e-5
            ? dstPhase
            : Math.atan2(workingStft.imag[srcIdx], workingStft.real[srcIdx]) * 2;

        workingStft.real[dstIdx] = finalMag * Math.cos(phaseToUse);
        workingStft.imag[dstIdx] = finalMag * Math.sin(phaseToUse);
        if (dstMag > 1e-5) {
          maskGainLinear[dstIdx] *= finalMag / dstMag;
        }
        hfPostSum += finalMag;
      }
    }

    if (hfPreSum > 1e-8) {
      bweHfGainDb = Math.max(0, linearToDb(hfPostSum / hfPreSum));
    }
  }

  // Inverse WOLA STFT back to time domain
  const wet: Float32Array = computeIstft(workingStft);

  // Post-pipeline Spectral Disruptor (Creative Master FX — runs prior to True-Peak Ceiling)
  if (config.disruptor?.enabled && config.disruptor.placement === 'post_pipeline') {
    const postDisrupt = applySpectralDisruptor(
      wet,
      sampleRate,
      config.disruptor,
      config.fftSize,
      config.overlapRatio
    );
    wet.set(postDisrupt.output);
    disruptorBinsAffected = postDisrupt.binsDisrupted;
    disruptorCombNullDb = postDisrupt.peakCombNullDb;
    disruptorPhaseDispersionRad = postDisrupt.phaseDispersionRad;
  }

  // 6B. Lookahead True-Peak Limiting
  if (config.enableStage6BweLimiter) {
    const ceilingLin = dbToLinear(config.truePeakCeilingDb);
    const lookahead = Math.round(0.002 * sampleRate);
    const releaseCoeff = Math.exp(-1 / (0.04 * sampleRate));
    let envGain = 1.0;

    for (let i = 0; i < wet.length; i++) {
      let localPeak = Math.abs(wet[i]);
      const endLook = Math.min(wet.length - 1, i + lookahead);
      for (let k = i + 1; k <= endLook; k++) {
        const a = Math.abs(wet[k]);
        if (a > localPeak) localPeak = a;
      }

      const desiredGain = localPeak > ceilingLin ? ceilingLin / localPeak : 1.0;
      if (desiredGain < envGain) {
        envGain = desiredGain;
      } else {
        envGain = releaseCoeff * envGain + (1 - releaseCoeff) * desiredGain;
      }

      const grDb = -linearToDb(envGain);
      if (grDb > limiterMaxGrDb) limiterMaxGrDb = grDb;

      wet[i] = Math.max(-ceilingLin, Math.min(ceilingLin, wet[i] * envGain));
    }
  }

  // =========================================================================
  // Loudness-Matched A/B Bypass & Delta ("Artifact-Only") Monitoring
  // =========================================================================
  const dryLufs = computeIntegratedLufs(dry, sampleRate);
  const wetLufs = computeIntegratedLufs(wet, sampleRate);
  const rawMatchGainDb = config.lufsMatchEnabled
    ? Math.max(-9, Math.min(9, dryLufs - wetLufs))
    : 0;
  const matchGainLin = dbToLinear(rawMatchGainDb);

  const wetMatched = new Float32Array(n);
  const delta = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    wetMatched[i] = Math.max(-0.99, Math.min(0.99, wet[i] * matchGainLin));
    // Artifact-only residual: Dry minus Wet (shows exactly what the pipeline removed/modified)
    delta[i] = dry[i] - wet[i];
  }

  // Compute stem energy shares and metrics
  const stemEntries: Array<{
    id: 'vocals' | 'drums' | 'bass' | 'other';
    label: string;
    buf: Float32Array;
  }> = [
    { id: 'vocals', label: 'Vocals', buf: stemVocals },
    { id: 'drums', label: 'Drums', buf: stemDrums },
    { id: 'bass', label: 'Bass', buf: stemBass },
    { id: 'other', label: 'Other', buf: stemOther },
  ];

  const stemEnergies = stemEntries.map(({ buf }) => {
    let e = 0;
    for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
    return e;
  });
  const totalStemEnergy = stemEnergies.reduce((a, b) => a + b, 0) + 1e-12;

  const stemMetrics: StemMetrics[] = stemEntries.map((entry, idx) => {
    const rmsDb = computeRmsDb(entry.buf);
    const peakDb = computeTruePeakDb(entry.buf);
    return {
      id: entry.id,
      label: entry.label,
      energySharePct: (stemEnergies[idx] / totalStemEnergy) * 100,
      rmsDb,
      peakDb,
      transientRatio: Math.max(0, peakDb - rmsDb),
    };
  });

  // Compute per-band safety cap & attenuation profile for 6 octave bands
  const bandDefs = [
    { label: '125 Hz', min: 60, max: 250, center: 125 },
    { label: '500 Hz', min: 250, max: 1000, center: 500 },
    { label: '2 kHz', min: 1000, max: 3500, center: 2000 },
    { label: '5 kHz', min: 3500, max: 7500, center: 5000 },
    { label: '10 kHz', min: 7500, max: 13000, center: 10000 },
    { label: '16 kHz', min: 13000, max: 22050, center: 16000 },
  ];

  const bandProfiles: BandMaskProfile[] = bandDefs.map((bd) => {
    let attenSum = 0;
    let synSum = 0;
    let capHits = 0;
    let count = 0;
    const minCapLin = dbToLinear(-config.maxAttenuationCapDb) * 1.02;

    for (let b = 1; b < numBins; b++) {
      const fHz = b * binHz;
      if (fHz < bd.min || fHz >= bd.max) continue;
      for (let f = 0; f < numFrames; f++) {
        const g = maskGainLinear[f * numBins + b];
        const gDb = linearToDb(g);
        if (gDb < 0) attenSum += -gDb;
        if (gDb > 0) synSum += gDb;
        if (g <= minCapLin && config.enableStage4ArtifactMask) capHits++;
        count++;
      }
    }

    return {
      centerHz: bd.center,
      label: bd.label,
      avgAttenuationDb: count > 0 ? attenSum / count : 0,
      avgSynthesisDb: count > 0 ? synSum / count : 0,
      capHitPct: count > 0 ? (capHits / count) * 100 : 0,
    };
  });

  // Build downsampled Spectrogram Snapshot (max 140 frames x 96 freq bins for crisp fast canvas)
  const spectrogram = buildSpectrogramSnapshot(
    dry,
    wetMatched,
    delta,
    maskGainLinear,
    numFrames,
    numBins,
    sampleRate
  );

  const stageTelemetry: StageTelemetry = {
    stage1ClippedSamplesRepaired: clippedRepaired,
    stage1DcOffsetRemovedDb: dcRemovedDb,
    stage2StemSumResidualDb,
    stage3PhaseCoherenceGainPct: phaseCoherenceGainPct,
    stage3TransientCrestGainDb: transientCrestGainDb,
    stage4MeanMaskAttenuationDb: stage4MeanAttenDb,
    stage4CapEngagements,
    stage5ResonancesSuppressed: resonancesSuppressed,
    stage5PeakNotchDb: peakNotchDb,
    stage6BweHfGainDb: bweHfGainDb,
    stage6LimiterMaxGrDb: limiterMaxGrDb,
    disruptorBinsAffected,
    disruptorCombNullDb,
    disruptorPhaseDispersionRad,
  };

  const dryMetrics = analyzeSignalMetrics(dry, sampleRate, cleanReference);
  const wetMetrics = analyzeSignalMetrics(wet, sampleRate, cleanReference);
  const wetMatchedMetrics = analyzeSignalMetrics(
    wetMatched,
    sampleRate,
    cleanReference
  );
  const deltaMetrics = analyzeSignalMetrics(delta, sampleRate, null);

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    sampleRate,
    channelCount: 1,
    durationSec: n / sampleRate,
    processingTimeMs: Math.max(1, Math.round(t1 - t0)),
    chunkCount: 1,
    dry,
    wet,
    wetMatched,
    delta,
    dryChannels: [dry],
    wetChannels: [wet],
    wetMatchedChannels: [wetMatched],
    deltaChannels: [delta],
    cleanReference,
    stems: {
      vocals: stemVocals,
      drums: stemDrums,
      bass: stemBass,
      other: stemOther,
    },
    stemChannels: {
      vocals: [stemVocals],
      drums: [stemDrums],
      bass: [stemBass],
      other: [stemOther],
    },
    stemMetrics,
    bandProfiles,
    stageTelemetry,
    dryMetrics,
    wetMetrics,
    wetMatchedMetrics,
    deltaMetrics,
    lufsMatchGainDb: rawMatchGainDb,
    olaSeamMaxErrorDb,
    spectrogram,
  };
}

export function buildSpectrogramSnapshot(
  dry: Float32Array,
  wet: Float32Array,
  delta: Float32Array,
  maskGainLinear: Float32Array,
  maskFrames: number,
  maskBins: number,
  sampleRate: number
): SpectrogramSnapshot {
  const fftSize = 512;
  const hopSize = Math.max(256, Math.floor(dry.length / 120));
  const dryStft = computeStft(dry, fftSize, hopSize);
  const wetStft = computeStft(wet, fftSize, hopSize);
  const deltaStft = computeStft(delta, fftSize, hopSize);

  const frames = Math.min(120, dryStft.numFrames);
  const bins = 96; // up to ~17 kHz nicely mapped
  const dryDb = new Float32Array(frames * bins);
  const wetDb = new Float32Array(frames * bins);
  const deltaDb = new Float32Array(frames * bins);
  const maskGainDb = new Float32Array(frames * bins);

  for (let f = 0; f < frames; f++) {
    const srcFrame = Math.min(
      dryStft.numFrames - 1,
      Math.floor((f / frames) * dryStft.numFrames)
    );
    const mFrame = Math.min(
      maskFrames - 1,
      Math.floor((f / frames) * maskFrames)
    );

    for (let b = 0; b < bins; b++) {
      // Slightly logarithmic-weighted bin mapping so mids & highs both remain readable
      const frac = b / (bins - 1);
      const srcBin = Math.min(
        dryStft.numBins - 1,
        Math.max(1, Math.round(Math.pow(frac, 1.35) * (dryStft.numBins - 1)))
      );
      const mBin = Math.min(
        maskBins - 1,
        Math.max(1, Math.round(Math.pow(frac, 1.35) * (maskBins - 1)))
      );

      const sIdx = srcFrame * dryStft.numBins + srcBin;
      const dIdx = f * bins + b;

      const dMag = Math.hypot(dryStft.real[sIdx], dryStft.imag[sIdx]);
      const wMag = Math.hypot(wetStft.real[sIdx], wetStft.imag[sIdx]);
      const xMag = Math.hypot(deltaStft.real[sIdx], deltaStft.imag[sIdx]);

      dryDb[dIdx] = Math.max(-90, Math.min(0, linearToDb(dMag / (fftSize * 0.25))));
      wetDb[dIdx] = Math.max(-90, Math.min(0, linearToDb(wMag / (fftSize * 0.25))));
      deltaDb[dIdx] = Math.max(-90, Math.min(0, linearToDb(xMag / (fftSize * 0.25))));
      maskGainDb[dIdx] = Math.max(
        -18,
        Math.min(12, linearToDb(maskGainLinear[mFrame * maskBins + mBin]))
      );
    }
  }

  return {
    frames,
    bins,
    sampleRate,
    durationSec: dry.length / sampleRate,
    dryDb,
    wetDb,
    deltaDb,
    maskGainDb,
  };
}
