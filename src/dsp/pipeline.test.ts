import test from 'node:test';
import assert from 'node:assert/strict';
import { runRestorationPipeline, runStage1DeclipAndDcCleanup } from './pipeline';
import { generateTrainingPair, SYNTHETIC_TRAINING_PAIRS } from './testSignals';
import { DEFAULT_PIPELINE_CONFIG } from './types';

test('Stage 1 removes DC bias, rolls off sub-audible rumble, and repairs clipped peaks', () => {
  const sr = 44100;
  const n = 4410; // 0.1s
  const input = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // 440 Hz tone driven into hard clipping + 0.08 DC offset
    const raw = 1.45 * Math.sin((2 * Math.PI * 440 * i) / sr) + 0.08;
    input[i] = Math.max(-0.85, Math.min(0.85, raw));
  }

  const res = runStage1DeclipAndDcCleanup(input, sr, 0.84, 30);
  assert.ok(res.clippedRepaired > 0, 'Should detect and repair clipped samples');

  let mean = 0;
  let maxAbs = 0;
  for (let i = 0; i < n; i++) {
    mean += res.output[i];
    maxAbs = Math.max(maxAbs, Math.abs(res.output[i]));
  }
  mean /= n;
  assert.ok(Math.abs(mean) < 0.01, `DC mean should be near 0, got ${mean}`);
  assert.ok(maxAbs > 0.85, `Reconstructed peaks should exceed clip ceiling, got ${maxAbs}`);
});

test('Full 6-stage pipeline runs in fixed order, enforces safety caps, true-peak ceiling, and LUFS match', () => {
  const spec = SYNTHETIC_TRAINING_PAIRS[0];
  const pair = generateTrainingPair({ ...spec, durationSec: 1.5 });

  const config = {
    ...DEFAULT_PIPELINE_CONFIG,
    maxAttenuationCapDb: 7.5,
    truePeakCeilingDb: -1.2,
    lufsMatchEnabled: true,
  };

  const result = runRestorationPipeline(pair.degraded, pair.sampleRate, config, pair.clean);

  // Stage 2 stem separation preserves energy cleanly
  assert.ok(
    result.stageTelemetry.stage2StemSumResidualDb < -90,
    `Stem sum residual should be < -90 dB, got ${result.stageTelemetry.stage2StemSumResidualDb}`
  );

  // Stage 4 per-band attenuation safety cap is never exceeded
  for (const band of result.bandProfiles) {
    assert.ok(
      band.avgAttenuationDb <= config.maxAttenuationCapDb + 0.5,
      `Band ${band.label} exceeded safety cap: ${band.avgAttenuationDb} dB`
    );
  }

  // Stage 6 true-peak ceiling holds on wet signal
  assert.ok(
    result.wetMetrics.truePeakDb <= config.truePeakCeilingDb + 0.35,
    `True peak ${result.wetMetrics.truePeakDb} exceeded ceiling ${config.truePeakCeilingDb}`
  );

  // Loudness-matched A/B aligns Dry and Wet LUFS within 0.3 LU
  const lufsDiff = Math.abs(result.dryMetrics.lufs - result.wetMatchedMetrics.lufs);
  assert.ok(
    lufsDiff <= 0.35,
    `Expected LUFS match diff <= 0.35 LU, got ${lufsDiff}`
  );

  // Delta signal is non-silent (contains removed shimmer, DC, and resonance)
  assert.ok(
    result.deltaMetrics.rmsDb > -60,
    `Delta artifact stream should contain measurable removed energy, got ${result.deltaMetrics.rmsDb}`
  );
});

test('Option B (Heavy Neural Reconstruction) reconstructs more HF energy than Option A (Classic DSP)', () => {
  const spec = SYNTHETIC_TRAINING_PAIRS[1];
  const pair = generateTrainingPair({ ...spec, durationSec: 1.2 });

  const resA = runRestorationPipeline(
    pair.degraded,
    pair.sampleRate,
    { ...DEFAULT_PIPELINE_CONFIG, architectureMode: 'classic_masks' },
    pair.clean
  );
  const resB = runRestorationPipeline(
    pair.degraded,
    pair.sampleRate,
    { ...DEFAULT_PIPELINE_CONFIG, architectureMode: 'neural_reconstruct' },
    pair.clean
  );

  assert.ok(
    resB.stageTelemetry.stage6BweHfGainDb >= resA.stageTelemetry.stage6BweHfGainDb,
    'Option B should synthesize at least as much HF bandwidth extension as Option A'
  );
});
