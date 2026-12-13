import { computeStft } from './fft';
import type { SignalMetrics } from './types';

export function linearToDb(val: number): number {
  return 20 * Math.log10(Math.max(Math.abs(val), 1e-7));
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Biquad filter coefficient helper for K-weighting (ITU-R BS.1770 approximation)
 */
function applyBiquad(
  input: Float32Array,
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number
): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * Computes integrated loudness in LUFS using ITU-R BS.1770 K-weighting
 * (pre-filter high-shelf + RLB high-pass + 400ms gated blocks).
 */
export function computeIntegratedLufs(
  signal: Float32Array,
  sampleRate: number
): number {
  if (signal.length === 0) return -70;

  // Stage 1 K-weighting shelf (+4 dB above ~1.6 kHz) designed for ~44.1/48k
  // Using bilinear transform design generalized by sampleRate
  const f0 = 1681.974450955533;
  const G = 3.999843853973347;
  const Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / sampleRate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / Q + K * K;
  const shelfB0 = (Vh + (Vb * K) / Q + K * K) / a0;
  const shelfB1 = (2 * (K * K - Vh)) / a0;
  const shelfB2 = (Vh - (Vb * K) / Q + K * K) / a0;
  const shelfA1 = (2 * (K * K - 1)) / a0;
  const shelfA2 = (1 - K / Q + K * K) / a0;

  const shelved = applyBiquad(signal, shelfB0, shelfB1, shelfB2, shelfA1, shelfA2);

  // Stage 2 RLB high-pass (~38 Hz)
  const f1 = 38.13547087602444;
  const Q1 = 0.5003270373238773;
  const K1 = Math.tan((Math.PI * f1) / sampleRate);
  const hpA0 = 1 + K1 / Q1 + K1 * K1;
  const hpB0 = 1 / hpA0;
  const hpB1 = -2 / hpA0;
  const hpB2 = 1 / hpA0;
  const hpA1 = (2 * (K1 * K1 - 1)) / hpA0;
  const hpA2 = (1 - K1 / Q1 + K1 * K1) / hpA0;

  const weighted = applyBiquad(shelved, hpB0, hpB1, hpB2, hpA1, hpA2);

  // 400ms blocks with 100ms hop
  const blockSamples = Math.max(1, Math.round(0.4 * sampleRate));
  const stepSamples = Math.max(1, Math.round(0.1 * sampleRate));
  const blockEnergies: number[] = [];

  for (let start = 0; start + blockSamples <= weighted.length; start += stepSamples) {
    let sumSq = 0;
    for (let i = 0; i < blockSamples; i++) {
      const s = weighted[start + i];
      sumSq += s * s;
    }
    const ms = sumSq / blockSamples;
    const lufsBlock = -0.691 + 10 * Math.log10(Math.max(ms, 1e-10));
    if (lufsBlock > -70) {
      blockEnergies.push(ms);
    }
  }

  if (blockEnergies.length === 0) {
    let sumSq = 0;
    for (let i = 0; i < weighted.length; i++) {
      sumSq += weighted[i] * weighted[i];
    }
    return Math.max(-70, -0.691 + 10 * Math.log10(Math.max(sumSq / weighted.length, 1e-10)));
  }

  const avgAbs = blockEnergies.reduce((acc, v) => acc + v, 0) / blockEnergies.length;
  const relGateLinear = avgAbs * Math.pow(10, -1.0); // -10 LU relative gate

  const gated = blockEnergies.filter((v) => v >= relGateLinear);
  const finalEnergy =
    gated.length > 0
      ? gated.reduce((acc, v) => acc + v, 0) / gated.length
      : avgAbs;

  return Math.max(-70, -0.691 + 10 * Math.log10(Math.max(finalEnergy, 1e-10)));
}

/**
 * 4x oversampled cubic Catmull-Rom True Peak estimator (dBTP).
 */
export function computeTruePeakDb(signal: Float32Array): number {
  let maxPeak = 0;
  for (let i = 0; i < signal.length; i++) {
    const a = Math.abs(signal[i]);
    if (a > maxPeak) maxPeak = a;

    if (i >= 1 && i + 2 < signal.length) {
      const p0 = signal[i - 1];
      const p1 = signal[i];
      const p2 = signal[i + 1];
      const p3 = signal[i + 2];
      for (const t of [0.25, 0.5, 0.75]) {
        const t2 = t * t;
        const t3 = t2 * t;
        const interp =
          0.5 *
          (2 * p1 +
            (-p0 + p2) * t +
            (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
            (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
        const absInterp = Math.abs(interp);
        if (absInterp > maxPeak) maxPeak = absInterp;
      }
    }
  }
  return linearToDb(maxPeak);
}

export function computeRmsDb(signal: Float32Array): number {
  if (signal.length === 0) return -120;
  let sumSq = 0;
  for (let i = 0; i < signal.length; i++) {
    sumSq += signal[i] * signal[i];
  }
  return 10 * Math.log10(Math.max(sumSq / signal.length, 1e-12));
}

export function computeSpectralRolloffHz(
  signal: Float32Array,
  sampleRate: number
): number {
  const fftSize = 1024;
  const hopSize = Math.max(512, Math.floor(signal.length / 400));
  const stft = computeStft(signal, fftSize, hopSize);
  const { numBins, numFrames, real, imag } = stft;
  const meanPow = new Float64Array(numBins);
  for (let f = 0; f < numFrames; f++) {
    const base = f * numBins;
    for (let b = 0; b < numBins; b++) {
      const r = real[base + b];
      const im = imag[base + b];
      meanPow[b] += r * r + im * im;
    }
  }
  let total = 0;
  for (let b = 0; b < numBins; b++) total += meanPow[b];
  if (total <= 1e-12) return 0;

  const target = 0.985 * total;
  let cum = 0;
  for (let b = 0; b < numBins; b++) {
    cum += meanPow[b];
    if (cum >= target) {
      return (b * sampleRate) / fftSize;
    }
  }
  return sampleRate / 2;
}

export function computeSnrDb(
  reference: Float32Array,
  estimate: Float32Array
): number {
  const len = Math.min(reference.length, estimate.length);
  let refPow = 0;
  let errPow = 0;
  for (let i = 0; i < len; i++) {
    const r = reference[i];
    const e = r - estimate[i];
    refPow += r * r;
    errPow += e * e;
  }
  return 10 * Math.log10(Math.max(refPow, 1e-12) / Math.max(errPow, 1e-12));
}

/**
 * Log-Spectral Distance (LSD) in dB — lower is closer to clean studio ground truth.
 */
export function computeLogSpectralDistanceDb(
  reference: Float32Array,
  estimate: Float32Array
): number {
  const fftSize = 1024;
  const hopSize = 512;
  const refStft = computeStft(reference, fftSize, hopSize);
  const estStft = computeStft(estimate, fftSize, hopSize);
  const frames = Math.min(refStft.numFrames, estStft.numFrames);
  const bins = refStft.numBins;

  let frameLsdSum = 0;
  for (let f = 0; f < frames; f++) {
    const base = f * bins;
    let binErrSum = 0;
    for (let b = 1; b < bins; b++) {
      const rr = refStft.real[base + b];
      const ri = refStft.imag[base + b];
      const er = estStft.real[base + b];
      const ei = estStft.imag[base + b];

      const pRef = Math.max(rr * rr + ri * ri, 1e-9);
      const pEst = Math.max(er * er + ei * ei, 1e-9);
      const diff = 10 * Math.log10(pRef) - 10 * Math.log10(pEst);
      binErrSum += diff * diff;
    }
    frameLsdSum += Math.sqrt(binErrSum / (bins - 1));
  }
  return frames > 0 ? frameLsdSum / frames : 0;
}

export function analyzeSignalMetrics(
  signal: Float32Array,
  sampleRate: number,
  cleanReference: Float32Array | null
): SignalMetrics {
  const lufs = computeIntegratedLufs(signal, sampleRate);
  const truePeakDb = computeTruePeakDb(signal);
  const rmsDb = computeRmsDb(signal);
  const crestFactorDb = Math.max(0, truePeakDb - rmsDb);
  const spectralRolloffHz = computeSpectralRolloffHz(signal, sampleRate);

  const snrVsCleanDb = cleanReference
    ? computeSnrDb(cleanReference, signal)
    : null;
  const lsdVsCleanDb = cleanReference
    ? computeLogSpectralDistanceDb(cleanReference, signal)
    : null;

  return {
    lufs,
    truePeakDb,
    rmsDb,
    crestFactorDb,
    spectralRolloffHz,
    snrVsCleanDb,
    lsdVsCleanDb,
  };
}

/**
 * Encodes mono or multi-channel (stereo) Float32Array buffers into a 16-bit or 24-bit PCM RIFF WAV Blob.
 */
export function encodeWavBlob(
  input: Float32Array | Float32Array[],
  sampleRate: number,
  bitDepth: 16 | 24 = 24
): Blob {
  const channels = Array.isArray(input) ? input : [input];
  const numChannels = Math.max(1, channels.length);
  const numSamples = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataLength = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  if (bitDepth === 16) {
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const clamped = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
        view.setInt16(
          offset,
          clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
          true
        );
        offset += 2;
      }
    }
  } else {
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const clamped = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
        const intVal = Math.round(
          clamped < 0 ? clamped * 0x800000 : clamped * 0x7fffff
        );
        view.setUint8(offset, intVal & 0xff);
        view.setUint8(offset + 1, (intVal >> 8) & 0xff);
        view.setUint8(offset + 2, (intVal >> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
