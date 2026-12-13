import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrainingManifestJson,
  generateTrainingPair,
  SYNTHETIC_TRAINING_PAIRS,
} from './testSignals';
import { runRestorationPipeline } from './pipeline';
import {
  DEFAULT_PIPELINE_CONFIG,
  METAL_INSTRUMENTAL_PIPELINE_CONFIG,
} from './types';

test('Metal instrumental training pairs generate clean/degraded ground-truth pairs and restore cleanly', () => {
  const metalSpecs = SYNTHETIC_TRAINING_PAIRS.filter(
    (s) => s.genre === 'metal_instrumental'
  );
  assert.equal(metalSpecs.length, 3, 'Should provide 3 Metal instrumental training pairs');

  for (const spec of metalSpecs) {
    const pair = generateTrainingPair({ ...spec, durationSec: 1.5 });
    assert.equal(pair.clean.length, Math.floor(spec.sampleRate * 1.5));
    assert.equal(pair.degraded.length, pair.clean.length);

    let cleanRms = 0;
    for (let i = 0; i < pair.clean.length; i++) {
      cleanRms += pair.clean[i] * pair.clean[i];
    }
    cleanRms = Math.sqrt(cleanRms / pair.clean.length);
    assert.ok(cleanRms > 0.05, `Metal pair ${spec.id} should have strong musical RMS`);

    const res = runRestorationPipeline(
      pair.degraded,
      pair.sampleRate,
      METAL_INSTRUMENTAL_PIPELINE_CONFIG,
      pair.clean
    );
    assert.ok(
      res.wetMetrics.truePeakDb <=
        METAL_INSTRUMENTAL_PIPELINE_CONFIG.truePeakCeilingDb + 0.35
    );
    assert.ok(res.wetMatchedMetrics.lsdVsCleanDb !== null);
    assert.ok(
      res.wetMatchedMetrics.lsdVsCleanDb <= (res.dryMetrics.lsdVsCleanDb ?? 999),
      `Metal treatment should reduce Log-Spectral Distance on ${spec.id}`
    );
    for (const band of res.bandProfiles) {
      assert.ok(
        band.avgAttenuationDb <=
          METAL_INSTRUMENTAL_PIPELINE_CONFIG.maxAttenuationCapDb + 0.5,
        `Band ${band.label} exceeded Metal cap`
      );
    }
  }

  const manifest = JSON.parse(buildTrainingManifestJson(metalSpecs));
  assert.equal(manifest.pairs.length, 3);
  assert.equal(manifest.pairs[0].genre, 'metal_instrumental');

  // Keep DEFAULT_PIPELINE_CONFIG check valid as well
  assert.ok(DEFAULT_PIPELINE_CONFIG.subSonicCutoffHz < METAL_INSTRUMENTAL_PIPELINE_CONFIG.subSonicCutoffHz);
});
