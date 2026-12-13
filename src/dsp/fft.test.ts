import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIstft,
  computeStft,
  fftInPlace,
  measureOlaSeamErrorDb,
} from './fft';

test('FFT/IFFT round-trip preserves signal within numerical precision', () => {
  const n = 256;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  const orig = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const val =
      0.6 * Math.sin((2 * Math.PI * 11 * i) / n) +
      0.3 * Math.cos((2 * Math.PI * 37 * i) / n);
    real[i] = val;
    orig[i] = val;
  }

  fftInPlace(real, imag, false);
  fftInPlace(real, imag, true);

  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    maxErr = Math.max(maxErr, Math.abs(real[i] - orig[i]));
    assert.ok(Math.abs(imag[i]) < 1e-5, 'Imaginary residual should be near zero');
  }
  assert.ok(maxErr < 1e-5, `Expected round-trip max error < 1e-5, got ${maxErr}`);
});

test('WOLA STFT -> ISTFT achieves near-perfect chunk seam reconstruction', () => {
  const sr = 22050;
  const len = 4096;
  const sig = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    sig[i] =
      0.5 * Math.sin((2 * Math.PI * 440 * i) / sr) +
      0.25 * Math.sin((2 * Math.PI * 1850 * i) / sr);
  }

  const stft = computeStft(sig, 1024, 256);
  const recon = computeIstft(stft);
  assert.equal(recon.length, sig.length);

  const seamErrDb = measureOlaSeamErrorDb(sig, 1024, 256);
  assert.ok(
    seamErrDb < -100,
    `Expected WOLA seam error < -100 dB, got ${seamErrDb} dB`
  );
});
