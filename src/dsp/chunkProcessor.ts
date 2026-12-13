import {
  analyzeSignalMetrics,
  computeIntegratedLufs,
  computeRmsDb,
  computeTruePeakDb,
  dbToLinear,
} from './metrics';
import { buildSpectrogramSnapshot, runRestorationPipeline } from './pipeline';
import type {
  BandMaskProfile,
  PipelineConfig,
  PipelineResult,
  StageTelemetry,
  StemMetrics,
} from './types';

export interface ChunkProgress {
  completedChunks: number;
  totalChunks: number;
  percent: number;
}

function mixDownToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const len = channels[0].length;
  const mono = new Float32Array(len);
  const inv = 1 / channels.length;
  for (let ch = 0; ch < channels.length; ch++) {
    const src = channels[ch];
    for (let i = 0; i < len; i++) {
      mono[i] += src[i] * inv;
    }
  }
  return mono;
}

/**
 * Processes an arbitrarily long mono or stereo audio buffer in overlap-added chunks
 * (using raised-cosine sin^2 / cos^2 crossfade seams) so full-length songs process
 * without UI blocking, click seams, or stereo image wobble.
 */
export async function runFullLengthPipelineAsync(
  dryChannels: Float32Array[],
  sampleRate: number,
  config: PipelineConfig,
  cleanReference: Float32Array | null = null,
  onProgress?: (progress: ChunkProgress) => void,
  signal?: AbortSignal
): Promise<PipelineResult> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const channelCount = Math.max(1, dryChannels.length);
  const totalSamples = dryChannels[0]?.length ?? 0;

  // Fast synchronous path for short mono signals
  const maxSingleChunkSamples = sampleRate * 8;
  if (channelCount === 1 && totalSamples <= maxSingleChunkSamples) {
    onProgress?.({ completedChunks: 1, totalChunks: 1, percent: 100 });
    return runRestorationPipeline(
      dryChannels[0],
      sampleRate,
      config,
      cleanReference
    );
  }

  // Overlap-add chunk parameters (6s core chunk, 250ms raised-cosine seam overlap)
  const chunkCoreSamples = Math.max(config.fftSize * 8, sampleRate * 6);
  const overlapSamples = Math.min(
    Math.floor(chunkCoreSamples * 0.25),
    Math.round(sampleRate * 0.25)
  );
  const hopSamples = Math.max(1, chunkCoreSamples - overlapSamples);

  const chunkStarts: number[] = [];
  for (let start = 0; start < totalSamples; start += hopSamples) {
    chunkStarts.push(start);
    if (start + chunkCoreSamples >= totalSamples) break;
  }
  if (chunkStarts.length === 0) chunkStarts.push(0);

  const totalUnits = chunkStarts.length * channelCount;
  let completedUnits = 0;

  // Pre-allocate full-length stereo/mono output buffers
  const wetChannels = Array.from(
    { length: channelCount },
    () => new Float32Array(totalSamples)
  );
  const stemVocalsCh = Array.from(
    { length: channelCount },
    () => new Float32Array(totalSamples)
  );
  const stemDrumsCh = Array.from(
    { length: channelCount },
    () => new Float32Array(totalSamples)
  );
  const stemBassCh = Array.from(
    { length: channelCount },
    () => new Float32Array(totalSamples)
  );
  const stemOtherCh = Array.from(
    { length: channelCount },
    () => new Float32Array(totalSamples)
  );
  const weightAccum = Array.from(
    { length: channelCount },
    () => new Float32Array(totalSamples)
  );

  // Aggregate telemetry across chunks
  let clippedTotal = 0;
  let dcRemovedMax = -120;
  let stemResidualWorst = -140;
  let phaseGainSum = 0;
  let crestGainSum = 0;
  let maskAttenSum = 0;
  let capHitsTotal = 0;
  let resonancesTotal = 0;
  let peakNotchMax = 0;
  let bweHfMax = 0;
  let limiterGrMax = 0;
  let olaSeamWorst = -140;
  let disruptorBinsTotal = 0;
  let disruptorCombMin = 0;
  let disruptorPhaseSum = 0;

  const bandAttenAccum = new Float64Array(6);
  const bandSynthAccum = new Float64Array(6);
  const bandCapAccum = new Float64Array(6);
  let lastBandProfiles: BandMaskProfile[] = [];
  const chunkMaskSnapshots: Float32Array[] = [];

  for (let cIdx = 0; cIdx < chunkStarts.length; cIdx++) {
    const start = chunkStarts[cIdx];
    const end = Math.min(totalSamples, start + chunkCoreSamples);
    const len = end - start;
    const isFirst = cIdx === 0;
    const isLast = cIdx === chunkStarts.length - 1;

    for (let ch = 0; ch < channelCount; ch++) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const slice = dryChannels[ch].subarray(start, end);
      const chunkRes = runRestorationPipeline(slice, sampleRate, config, null);
      if (ch === 0) {
        chunkMaskSnapshots.push(chunkRes.spectrogram.maskGainDb);
      }

      // Accumulate with raised-cosine crossfade across overlap boundaries
      for (let i = 0; i < len; i++) {
        let w = 1.0;
        if (!isFirst && i < overlapSamples) {
          const theta = (Math.PI * 0.5 * i) / overlapSamples;
          w = Math.sin(theta) ** 2;
        }
        if (!isLast && i >= len - overlapSamples && len > overlapSamples) {
          const rem = len - 1 - i;
          const theta = (Math.PI * 0.5 * rem) / overlapSamples;
          w = Math.min(w, Math.sin(theta) ** 2);
        }

        const dstIdx = start + i;
        wetChannels[ch][dstIdx] += chunkRes.wet[i] * w;
        stemVocalsCh[ch][dstIdx] += chunkRes.stems.vocals[i] * w;
        stemDrumsCh[ch][dstIdx] += chunkRes.stems.drums[i] * w;
        stemBassCh[ch][dstIdx] += chunkRes.stems.bass[i] * w;
        stemOtherCh[ch][dstIdx] += chunkRes.stems.other[i] * w;
        weightAccum[ch][dstIdx] += w;
      }

      // Telemetry aggregation
      const st = chunkRes.stageTelemetry;
      if (ch === 0) {
        clippedTotal += st.stage1ClippedSamplesRepaired;
        resonancesTotal += st.stage5ResonancesSuppressed;
        disruptorBinsTotal += st.disruptorBinsAffected ?? 0;
      }
      dcRemovedMax = Math.max(dcRemovedMax, st.stage1DcOffsetRemovedDb);
      stemResidualWorst = Math.max(stemResidualWorst, st.stage2StemSumResidualDb);
      phaseGainSum += st.stage3PhaseCoherenceGainPct;
      crestGainSum += st.stage3TransientCrestGainDb;
      maskAttenSum += st.stage4MeanMaskAttenuationDb;
      capHitsTotal += st.stage4CapEngagements;
      peakNotchMax = Math.max(peakNotchMax, st.stage5PeakNotchDb);
      bweHfMax = Math.max(bweHfMax, st.stage6BweHfGainDb);
      limiterGrMax = Math.max(limiterGrMax, st.stage6LimiterMaxGrDb);
      olaSeamWorst = Math.max(olaSeamWorst, chunkRes.olaSeamMaxErrorDb);
      disruptorCombMin = Math.min(disruptorCombMin, st.disruptorCombNullDb ?? 0);
      disruptorPhaseSum += st.disruptorPhaseDispersionRad ?? 0;

      lastBandProfiles = chunkRes.bandProfiles;
      for (let b = 0; b < chunkRes.bandProfiles.length; b++) {
        bandAttenAccum[b] += chunkRes.bandProfiles[b].avgAttenuationDb;
        bandSynthAccum[b] += chunkRes.bandProfiles[b].avgSynthesisDb;
        bandCapAccum[b] += chunkRes.bandProfiles[b].capHitPct;
      }

      completedUnits++;
      onProgress?.({
        completedChunks: completedUnits,
        totalChunks: totalUnits,
        percent: Math.round((completedUnits / totalUnits) * 100),
      });

      // Yield to browser event loop between heavy chunks so UI never stalls
      if (totalUnits > 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  }

  // Normalize overlap-added buffers
  for (let ch = 0; ch < channelCount; ch++) {
    const wArr = weightAccum[ch];
    for (let i = 0; i < totalSamples; i++) {
      const invW = wArr[i] > 1e-6 ? 1 / wArr[i] : 1;
      wetChannels[ch][i] *= invW;
      stemVocalsCh[ch][i] *= invW;
      stemDrumsCh[ch][i] *= invW;
      stemBassCh[ch][i] *= invW;
      stemOtherCh[ch][i] *= invW;
    }
  }

  // Stereo-linked loudness matching & Delta computation
  const dryMono = mixDownToMono(dryChannels);
  const wetMono = mixDownToMono(wetChannels);

  const dryLufs = computeIntegratedLufs(dryMono, sampleRate);
  const wetLufs = computeIntegratedLufs(wetMono, sampleRate);
  const rawMatchGainDb = config.lufsMatchEnabled
    ? Math.max(-9, Math.min(9, dryLufs - wetLufs))
    : 0;
  const matchGainLin = dbToLinear(rawMatchGainDb);

  const wetMatchedChannels = Array.from(
    { length: channelCount },
    () => new Float32Array(totalSamples)
  );
  const deltaChannels = Array.from(
    { length: channelCount },
    () => new Float32Array(totalSamples)
  );

  for (let ch = 0; ch < channelCount; ch++) {
    const srcDry = dryChannels[ch];
    const srcWet = wetChannels[ch];
    const dstMatch = wetMatchedChannels[ch];
    const dstDelta = deltaChannels[ch];
    for (let i = 0; i < totalSamples; i++) {
      dstMatch[i] = Math.max(-0.99, Math.min(0.99, srcWet[i] * matchGainLin));
      dstDelta[i] = srcDry[i] - srcWet[i];
    }
  }

  const wetMatchedMono = mixDownToMono(wetMatchedChannels);
  const deltaMono = mixDownToMono(deltaChannels);
  const stemsMono = {
    vocals: mixDownToMono(stemVocalsCh),
    drums: mixDownToMono(stemDrumsCh),
    bass: mixDownToMono(stemBassCh),
    other: mixDownToMono(stemOtherCh),
  };

  // Stem metrics across full song
  const stemList: Array<{
    id: 'vocals' | 'drums' | 'bass' | 'other';
    label: string;
    buf: Float32Array;
  }> = [
    { id: 'vocals', label: 'Vocals', buf: stemsMono.vocals },
    { id: 'drums', label: 'Drums', buf: stemsMono.drums },
    { id: 'bass', label: 'Bass', buf: stemsMono.bass },
    { id: 'other', label: 'Other', buf: stemsMono.other },
  ];
  const stemEnergies = stemList.map((s) => {
    let e = 0;
    const step = Math.max(1, Math.floor(s.buf.length / 200000));
    for (let i = 0; i < s.buf.length; i += step) {
      e += s.buf[i] * s.buf[i];
    }
    return e;
  });
  const totalStemE = stemEnergies.reduce((a, b) => a + b, 0) + 1e-12;
  const stemMetrics: StemMetrics[] = stemList.map((entry, idx) => {
    const rmsDb = computeRmsDb(entry.buf);
    const peakDb = computeTruePeakDb(entry.buf);
    return {
      id: entry.id,
      label: entry.label,
      energySharePct: (stemEnergies[idx] / totalStemE) * 100,
      rmsDb,
      peakDb,
      transientRatio: Math.max(0, peakDb - rmsDb),
    };
  });

  const bandProfiles: BandMaskProfile[] = lastBandProfiles.map((bp, idx) => ({
    ...bp,
    avgAttenuationDb: bandAttenAccum[idx] / totalUnits,
    avgSynthesisDb: bandSynthAccum[idx] / totalUnits,
    capHitPct: bandCapAccum[idx] / totalUnits,
  }));

  const dummyMaskGain = new Float32Array(120 * 96);
  dummyMaskGain.fill(1.0);
  const spectrogram = buildSpectrogramSnapshot(
    dryMono,
    wetMatchedMono,
    deltaMono,
    dummyMaskGain,
    120,
    96,
    sampleRate
  );

  // Stitch per-chunk maskGainDb into full-length spectrogram
  if (chunkMaskSnapshots.length > 0) {
    const frames = spectrogram.frames;
    const bins = spectrogram.bins;
    for (let f = 0; f < frames; f++) {
      const cIdx = Math.min(
        chunkMaskSnapshots.length - 1,
        Math.floor((f / frames) * chunkMaskSnapshots.length)
      );
      const snap = chunkMaskSnapshots[cIdx];
      const snapFrames = Math.floor(snap.length / bins);
      const localF = Math.min(
        Math.max(0, snapFrames - 1),
        Math.floor((((f / frames) * chunkMaskSnapshots.length) - cIdx) * snapFrames)
      );
      for (let b = 0; b < bins; b++) {
        spectrogram.maskGainDb[f * bins + b] = snap[localF * bins + b] ?? 0;
      }
    }
  }

  const stageTelemetry: StageTelemetry = {
    stage1ClippedSamplesRepaired: clippedTotal,
    stage1DcOffsetRemovedDb: dcRemovedMax,
    stage2StemSumResidualDb: stemResidualWorst,
    stage3PhaseCoherenceGainPct: phaseGainSum / totalUnits,
    stage3TransientCrestGainDb: crestGainSum / totalUnits,
    stage4MeanMaskAttenuationDb: maskAttenSum / totalUnits,
    stage4CapEngagements: capHitsTotal,
    stage5ResonancesSuppressed: resonancesTotal,
    stage5PeakNotchDb: peakNotchMax,
    stage6BweHfGainDb: bweHfMax,
    stage6LimiterMaxGrDb: limiterGrMax,
    disruptorBinsAffected: disruptorBinsTotal,
    disruptorCombNullDb: disruptorCombMin,
    disruptorPhaseDispersionRad: disruptorPhaseSum / totalUnits,
  };

  const dryMetrics = analyzeSignalMetrics(dryMono, sampleRate, cleanReference);
  const wetMetrics = analyzeSignalMetrics(wetMono, sampleRate, cleanReference);
  const wetMatchedMetrics = analyzeSignalMetrics(
    wetMatchedMono,
    sampleRate,
    cleanReference
  );
  const deltaMetrics = analyzeSignalMetrics(deltaMono, sampleRate, null);

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    sampleRate,
    channelCount,
    durationSec: totalSamples / sampleRate,
    processingTimeMs: Math.max(1, Math.round(t1 - t0)),
    chunkCount: chunkStarts.length,
    dry: dryMono,
    wet: wetMono,
    wetMatched: wetMatchedMono,
    delta: deltaMono,
    dryChannels,
    wetChannels,
    wetMatchedChannels,
    deltaChannels,
    cleanReference,
    stems: stemsMono,
    stemChannels: {
      vocals: stemVocalsCh,
      drums: stemDrumsCh,
      bass: stemBassCh,
      other: stemOtherCh,
    },
    stemMetrics,
    bandProfiles,
    stageTelemetry,
    dryMetrics,
    wetMetrics,
    wetMatchedMetrics,
    deltaMetrics,
    lufsMatchGainDb: rawMatchGainDb,
    olaSeamMaxErrorDb: olaSeamWorst,
    spectrogram,
  };
}
