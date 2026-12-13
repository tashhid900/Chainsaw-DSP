import test from 'node:test';
import assert from 'node:assert/strict';
import { runFullLengthPipelineAsync } from './chunkProcessor';
import { encodeWavBlob } from './metrics';
import { DEFAULT_PIPELINE_CONFIG } from './types';

test('runFullLengthPipelineAsync processes multi-chunk stereo tracks cleanly with zero seam clicks', async () => {
  const sr = 16000;
  const durationSec = 9.0; // forces 2 overlap-added chunks (> 8s threshold)
  const n = sr * durationSec;
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    left[i] = 0.45 * Math.sin(2 * Math.PI * 330 * t) + 0.15 * Math.sin(2 * Math.PI * 1400 * t);
    right[i] = 0.4 * Math.sin(2 * Math.PI * 440 * t) + 0.12 * Math.sin(2 * Math.PI * 2200 * t);
  }

  let lastPct = 0;
  const result = await runFullLengthPipelineAsync(
    [left, right],
    sr,
    DEFAULT_PIPELINE_CONFIG,
    null,
    (p) => {
      lastPct = p.percent;
    }
  );

  assert.equal(result.channelCount, 2);
  assert.ok(result.chunkCount >= 2, `Expected >= 2 chunks, got ${result.chunkCount}`);
  assert.equal(result.wetChannels.length, 2);
  assert.equal(result.wetChannels[0].length, n);
  assert.equal(result.wetChannels[1].length, n);
  assert.equal(lastPct, 100);

  // Verify no NaN or sudden boundary click at chunk boundary (~5.75s - 6.0s)
  for (let ch = 0; ch < 2; ch++) {
    const buf = result.wetChannels[ch];
    for (let i = 1; i < buf.length; i++) {
      assert.ok(Number.isFinite(buf[i]), 'Sample must be finite');
    }
    const seamCenter = sr * 6 - Math.round(sr * 0.125);
    let maxStep = 0;
    for (let i = seamCenter - 200; i < seamCenter + 200; i++) {
      maxStep = Math.max(maxStep, Math.abs(buf[i] - buf[i - 1]));
    }
    assert.ok(maxStep < 0.45, `Expected click-free seam step < 0.45, got ${maxStep}`);
  }
});

test('encodeWavBlob produces valid stereo 16-bit and 24-bit RIFF WAV headers of exact byte size', async () => {
  const sr = 44100;
  const n = 1000;
  const l = new Float32Array(n).fill(0.25);
  const r = new Float32Array(n).fill(-0.25);

  const blob16 = encodeWavBlob([l, r], sr, 16);
  assert.equal(blob16.size, 44 + n * 2 * 2);

  const blob24 = encodeWavBlob([l, r], sr, 24);
  assert.equal(blob24.size, 44 + n * 2 * 3);

  const headerBuf = await blob24.slice(0, 44).arrayBuffer();
  const view = new DataView(headerBuf);
  assert.equal(view.getUint16(22, true), 2); // 2 channels
  assert.equal(view.getUint32(24, true), 44100); // sampleRate
  assert.equal(view.getUint16(34, true), 24); // 24-bit
});
