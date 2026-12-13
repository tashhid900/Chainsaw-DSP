import test from 'node:test';
import assert from 'node:assert/strict';
import { applySpectralDisruptor } from './spectralDisruptor';
import { runRestorationPipeline } from './pipeline';
import { generateTrainingPair, SYNTHETIC_TRAINING_PAIRS } from './testSignals';
import {
  DEFAULT_DISRUPTOR_CONFIG,
  METAL_INSTRUMENTAL_PIPELINE_CONFIG,
  SPECTRAL_DISRUPTOR_PRESETS,
} from './types';

test('Spectral Disruptor is lossless bypass when disabled and alters spectrum when enabled', () => {
  const metalSpec = SYNTHETIC_TRAINING_PAIRS.find(
    (s) => s.id === 'metal-thrash-chug'
  )!;
  const pair = generateTrainingPair({ ...metalSpec, durationSec: 1.2 });

  const bypassed = applySpectralDisruptor(
    pair.clean,
    pair.sampleRate,
    DEFAULT_DISRUPTOR_CONFIG
  );
  assert.equal(bypassed.binsDisrupted, 0);
  assert.equal(bypassed.output[1000], pair.clean[1000]);

  const disrupted = applySpectralDisruptor(pair.clean, pair.sampleRate, {
    ...SPECTRAL_DISRUPTOR_PRESETS.djent_glitch,
    placement: 'post_pipeline',
  });
  assert.ok(disrupted.binsDisrupted > 500, 'Should disrupt STFT bins');
  assert.ok(disrupted.peakCombNullDb < -3, 'Should carve comb teeth');
  assert.ok(disrupted.phaseDispersionRad > 0.1, 'Should disperse phase');

  let diffSq = 0;
  for (let i = 0; i < pair.clean.length; i++) {
    const d = pair.clean[i] - disrupted.output[i];
    diffSq += d * d;
    assert.ok(Number.isFinite(disrupted.output[i]));
  }
  assert.ok(Math.sqrt(diffSq / pair.clean.length) > 0.02);
});

test('Pipeline executes Spectral Disruptor cleanly in both post_pipeline and pre_pipeline modes', () => {
  const metalSpec = SYNTHETIC_TRAINING_PAIRS.find(
    (s) => s.id === 'metal-prog-djent'
  )!;
  const pair = generateTrainingPair({ ...metalSpec, durationSec: 1.2 });

  const postRes = runRestorationPipeline(
    pair.degraded,
    pair.sampleRate,
    {
      ...METAL_INSTRUMENTAL_PIPELINE_CONFIG,
      disruptor: {
        ...SPECTRAL_DISRUPTOR_PRESETS.phase_vortex,
        placement: 'post_pipeline',
      },
    },
    pair.clean
  );
  assert.ok((postRes.stageTelemetry.disruptorBinsAffected ?? 0) > 500);
  assert.ok(
    postRes.wetMetrics.truePeakDb <=
      METAL_INSTRUMENTAL_PIPELINE_CONFIG.truePeakCeilingDb + 0.35,
    'True-peak limiter must hold ceiling after post-pipeline Spectral Disruptor'
  );

  const preRes = runRestorationPipeline(
    pair.clean,
    pair.sampleRate,
    {
      ...METAL_INSTRUMENTAL_PIPELINE_CONFIG,
      disruptor: {
        ...SPECTRAL_DISRUPTOR_PRESETS.codec_annihilator,
        placement: 'pre_pipeline',
      },
    },
    pair.clean
  );
  assert.ok((preRes.stageTelemetry.disruptorBinsAffected ?? 0) > 500);
  assert.ok(
    preRes.deltaMetrics.rmsDb > -45,
    'Pre-pipeline disruption should produce measurable Delta artifacts removed by Stages 1-6'
  );
});
