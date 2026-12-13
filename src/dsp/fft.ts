/**
 * Pure TypeScript Radix-2 Cooley-Tukey FFT & Overlap-Add STFT engine.
 * Designed for deterministic, zero-click chunked spectral processing.
 */

export function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

export function createHannWindow(size: number): Float32Array {
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / size));
  }
  return win;
}

/**
 * In-place complex Radix-2 FFT.
 * `inverse = true` computes IFFT scaled by 1/N.
 */
export function fftInPlace(
  real: Float32Array,
  imag: Float32Array,
  inverse = false
): void {
  const n = real.length;
  if (!isPowerOfTwo(n) || imag.length !== n) {
    throw new Error(`FFT length must be a power of 2 (got ${n})`);
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      const ti = imag[i];
      real[i] = real[j];
      imag[i] = imag[j];
      real[j] = tr;
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  // Butterfly stages
  const sign = inverse ? 1 : -1;
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angleStep = (sign * 2 * Math.PI) / size;
    const wStepR = Math.cos(angleStep);
    const wStepI = Math.sin(angleStep);

    for (let start = 0; start < n; start += size) {
      let wR = 1;
      let wI = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;

        const oddR = real[oddIdx] * wR - imag[oddIdx] * wI;
        const oddI = real[oddIdx] * wI + imag[oddIdx] * wR;

        real[oddIdx] = real[evenIdx] - oddR;
        imag[oddIdx] = imag[evenIdx] - oddI;
        real[evenIdx] += oddR;
        imag[evenIdx] += oddI;

        const nextWR = wR * wStepR - wI * wStepI;
        wI = wR * wStepI + wI * wStepR;
        wR = nextWR;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] *= invN;
      imag[i] *= invN;
    }
  }
}

export interface StftData {
  fftSize: number;
  hopSize: number;
  numBins: number;
  numFrames: number;
  originalLength: number;
  real: Float32Array; // numFrames * numBins
  imag: Float32Array; // numFrames * numBins
}

/**
 * Forward STFT with reflection/zero padding so chunk boundaries reconstruct cleanly.
 */
export function computeStft(
  signal: Float32Array,
  fftSize: number,
  hopSize: number
): StftData {
  const win = createHannWindow(fftSize);
  const numBins = (fftSize >> 1) + 1;
  const padLeft = fftSize - hopSize;
  const paddedLength = signal.length + padLeft + fftSize;
  const numFrames = Math.max(1, Math.ceil((paddedLength - fftSize) / hopSize) + 1);

  const realOut = new Float32Array(numFrames * numBins);
  const imagOut = new Float32Array(numFrames * numBins);

  const bufR = new Float32Array(fftSize);
  const bufI = new Float32Array(fftSize);

  for (let f = 0; f < numFrames; f++) {
    const offset = f * hopSize - padLeft;
    bufI.fill(0);
    for (let i = 0; i < fftSize; i++) {
      const idx = offset + i;
      const sample = idx >= 0 && idx < signal.length ? signal[idx] : 0;
      bufR[i] = sample * win[i];
    }

    fftInPlace(bufR, bufI, false);

    const frameBase = f * numBins;
    for (let b = 0; b < numBins; b++) {
      realOut[frameBase + b] = bufR[b];
      imagOut[frameBase + b] = bufI[b];
    }
  }

  return {
    fftSize,
    hopSize,
    numBins,
    numFrames,
    originalLength: signal.length,
    real: realOut,
    imag: imagOut,
  };
}

/**
 * Inverse STFT using Weighted Overlap-Add (WOLA) with squared Hann normalization
 * to guarantee click-free chunk seams even under time-varying spectral masks.
 */
export function computeIstft(stft: StftData): Float32Array {
  const { fftSize, hopSize, numBins, numFrames, originalLength, real, imag } = stft;
  const win = createHannWindow(fftSize);
  const padLeft = fftSize - hopSize;
  const outLength = numFrames * hopSize + fftSize;
  const accum = new Float32Array(outLength);
  const winNorm = new Float32Array(outLength);

  const bufR = new Float32Array(fftSize);
  const bufI = new Float32Array(fftSize);

  for (let f = 0; f < numFrames; f++) {
    const frameBase = f * numBins;
    bufR[0] = real[frameBase];
    bufI[0] = imag[frameBase];

    const nyquistBin = fftSize >> 1;
    for (let b = 1; b < nyquistBin; b++) {
      const r = real[frameBase + b];
      const im = imag[frameBase + b];
      bufR[b] = r;
      bufI[b] = im;
      bufR[fftSize - b] = r;
      bufI[fftSize - b] = -im;
    }
    bufR[nyquistBin] = real[frameBase + nyquistBin];
    bufI[nyquistBin] = 0;

    fftInPlace(bufR, bufI, true);

    const outOffset = f * hopSize;
    for (let i = 0; i < fftSize; i++) {
      const w = win[i];
      accum[outOffset + i] += bufR[i] * w;
      winNorm[outOffset + i] += w * w;
    }
  }

  const output = new Float32Array(originalLength);
  for (let i = 0; i < originalLength; i++) {
    const idx = i + padLeft;
    const norm = winNorm[idx];
    output[i] = norm > 1e-8 ? accum[idx] / norm : 0;
  }
  return output;
}

/**
 * Measures maximum overlap-add boundary error (in dB) when running an identity STFT->ISTFT
 * round-trip across chunk boundaries. Lower (e.g. < -100 dB) means zero seam artifacts.
 */
export function measureOlaSeamErrorDb(
  signal: Float32Array,
  fftSize: number,
  hopSize: number
): number {
  const stft = computeStft(signal, fftSize, hopSize);
  const reconstructed = computeIstft(stft);
  let maxErr = 0;
  for (let i = 0; i < signal.length; i++) {
    const err = Math.abs(signal[i] - reconstructed[i]);
    if (err > maxErr) maxErr = err;
  }
  return 20 * Math.log10(Math.max(maxErr, 1e-7));
}
