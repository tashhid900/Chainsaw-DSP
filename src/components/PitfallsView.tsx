import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { encodeWavBlob } from '../dsp/metrics';
import {
  buildTrainingManifestJson,
  generateTrainingPair,
  SYNTHETIC_TRAINING_PAIRS,
} from '../dsp/testSignals';
import type {
  MonitorMode,
  PipelineConfig,
  PipelineResult,
  SyntheticTrackSpec,
} from '../dsp/types';
import { BandSafetyChart } from './BandSafetyChart';

interface PitfallsViewProps {
  config: PipelineConfig;
  selectedPairId: string;
  isCustomUpload: boolean;
  result: PipelineResult | null;
  monitorMode: MonitorMode;
  deltaBoostDb: number;
  onSelectPair: (id: string) => void;
  onUpdateConfig: (patch: Partial<PipelineConfig>) => void;
  onSetMonitorMode: (mode: MonitorMode) => void;
  onSetDeltaBoostDb: (db: number) => void;
}

type PairGenreFilter = 'all' | 'metal_instrumental' | 'general';

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const PitfallsView: React.FC<PitfallsViewProps> = ({
  config,
  selectedPairId,
  isCustomUpload,
  result,
  monitorMode,
  deltaBoostDb,
  onSelectPair,
  onUpdateConfig,
  onSetMonitorMode,
  onSetDeltaBoostDb,
}) => {
  const [genreFilter, setGenreFilter] = useState<PairGenreFilter>('metal_instrumental');

  const filteredPairs = useMemo(() => {
    if (genreFilter === 'all') return SYNTHETIC_TRAINING_PAIRS;
    return SYNTHETIC_TRAINING_PAIRS.filter((p) => p.genre === genreFilter);
  }, [genreFilter]);

  const handleDownloadWavPair = (
    spec: SyntheticTrackSpec,
    kind: 'clean' | 'degraded'
  ) => {
    const pair = generateTrainingPair(spec);
    const buffer = kind === 'clean' ? pair.clean : pair.degraded;
    const blob = encodeWavBlob(buffer, pair.sampleRate, 24);
    triggerBlobDownload(blob, `${spec.id}-${kind}-24bit.wav`);
  };

  const handleDownloadManifest = () => {
    const targetSpecs =
      genreFilter === 'all' ? SYNTHETIC_TRAINING_PAIRS : filteredPairs;
    const json = buildTrainingManifestJson(targetSpecs);
    const blob = new Blob([json], { type: 'application/json' });
    const slug =
      genreFilter === 'metal_instrumental'
        ? 'metal-instrumental-training-manifest.json'
        : 'chainsaw-training-manifest.json';
    triggerBlobDownload(blob, slug);
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
      <section className="space-y-2 border-b border-[#1E2633] pb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100 text-balance">
          Practical Pitfall Guardrails & Calibration
        </h1>
        <p className="text-sm text-slate-300 max-w-3xl leading-relaxed">
          Every stage includes structural guardrails to keep measurements honest,
          expose removed artifacts immediately, prevent overlap-add seam clicks, and
          cap band attenuation so sparse musical passages never turn hollow.
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Training Data Pairs */}
        <section className="border border-[#1E2633] bg-[#0D1118] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 max-w-md">
              <h2 className="text-base font-semibold text-slate-100">
                01. Ground-Truth Training Data Pairs
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Clean studio stems degraded synthetically with codec shimmer, clipping,
                phase smear, and band-limiting provide exact SNR and Log-Spectral
                Distance ground truth without scraping external audio.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadManifest}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono border border-[#1E2633] bg-[#090C11] text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Manifest (JSON)
            </button>
          </div>

          <div
            role="group"
            aria-label="Training pair genre filter"
            className="inline-flex border border-[#1E2633] bg-[#090C11]"
          >
            {(
              [
                { id: 'metal_instrumental', label: 'Metal Instrumental' },
                { id: 'general', label: 'General Mix' },
                { id: 'all', label: 'All Pairs' },
              ] as const
            ).map((tab, idx) => {
              const active = genreFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGenreFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    idx > 0 ? 'border-l border-[#1E2633]' : ''
                  } ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="divide-y divide-[#1E2633] border-t border-b border-[#1E2633]">
            {filteredPairs.map((pair) => {
              const active = !isCustomUpload && selectedPairId === pair.id;
              return (
                <div
                  key={pair.id}
                  className={`py-3 px-2.5 transition-colors space-y-2 ${
                    active ? 'bg-cyan-500/10' : 'bg-transparent hover:bg-[#10151E]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectPair(pair.id)}
                      className="text-left flex-1 min-w-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                    >
                      <div
                        className={`text-xs font-semibold ${
                          active ? 'text-cyan-200' : 'text-slate-100'
                        }`}
                      >
                        {pair.title}
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono text-slate-400">
                        {pair.subtitle}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectPair(pair.id)}
                      className={`px-2 py-1 text-[11px] font-mono border whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                          : 'border-[#1E2633] bg-[#090C11] text-cyan-300 hover:border-cyan-500/50'
                      }`}
                    >
                      {active ? 'Loaded' : 'Load Pair'}
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {pair.flawSummary}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleDownloadWavPair(pair, 'clean')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono border border-[#1E2633] bg-[#090C11] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-200 transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      Clean WAV (24-bit)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadWavPair(pair, 'degraded')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono border border-[#1E2633] bg-[#090C11] text-slate-300 hover:border-amber-500/50 hover:text-amber-200 transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      Degraded WAV (24-bit)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {result && result.dryMetrics.snrVsCleanDb !== null && (
            <div className="grid grid-cols-2 gap-3 pt-1 font-mono text-xs">
              <div>
                <div className="text-slate-400 text-[11px]">SNR vs Clean Truth</div>
                <div className="text-slate-100 mt-0.5">
                  {result.dryMetrics.snrVsCleanDb.toFixed(2)} dB →{' '}
                  <span className="text-cyan-300 font-semibold">
                    {result.wetMatchedMetrics.snrVsCleanDb?.toFixed(2)} dB
                  </span>
                </div>
              </div>
              <div>
                <div className="text-slate-400 text-[11px]">
                  Log-Spectral Distance
                </div>
                <div className="text-slate-100 mt-0.5">
                  {result.dryMetrics.lsdVsCleanDb?.toFixed(2)} dB →{' '}
                  <span className="text-cyan-300 font-semibold">
                    {result.wetMatchedMetrics.lsdVsCleanDb?.toFixed(2)} dB
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 2. Loudness-Matched A/B & 3. Delta Monitoring */}
        <section className="border border-[#1E2633] bg-[#0D1118] p-5 space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  02. Loudness-Matched A/B Bypass
                </h2>
                <p className="text-xs text-slate-400">
                  Locks Dry and Wet integrated LUFS so louder output never masquerades
                  as cleaner restoration.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.lufsMatchEnabled}
                onClick={() =>
                  onUpdateConfig({ lufsMatchEnabled: !config.lufsMatchEnabled })
                }
                className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                  config.lufsMatchEnabled
                    ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-[#1E2633] bg-[#0B0E14] text-slate-400'
                }`}
              >
                {config.lufsMatchEnabled ? 'LUFS Locked' : 'Raw Gain'}
              </button>
            </div>

            {result && (
              <div className="grid grid-cols-3 gap-3 py-3 border-t border-b border-[#1E2633] font-mono text-xs">
                <div>
                  <div className="text-[11px] text-slate-400">Dry Input</div>
                  <div className="text-slate-100 text-sm mt-0.5">
                    {result.dryMetrics.lufs.toFixed(1)} LUFS
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Wet Playback</div>
                  <div className="text-cyan-300 text-sm mt-0.5">
                    {result.wetMatchedMetrics.lufs.toFixed(1)} LUFS
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Match Offset</div>
                  <div className="text-slate-200 text-sm mt-0.5">
                    {result.lufsMatchGainDb >= 0 ? '+' : ''}
                    {result.lufsMatchGainDb.toFixed(2)} dB
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 pt-4 border-t border-[#1E2633]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  03. Artifact-Only (&ldquo;Delta&rdquo;) Monitoring
                </h2>
                <p className="text-xs text-slate-400">
                  Solos Dry minus Wet so removed shimmer, ringing, and over-processed
                  transients are immediately exposed.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onSetMonitorMode(monitorMode === 'delta' ? 'wet' : 'delta')
                }
                className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                  monitorMode === 'delta'
                    ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                    : 'border-[#1E2633] bg-[#0B0E14] text-slate-300 hover:text-white'
                }`}
              >
                {monitorMode === 'delta' ? 'Delta Active' : 'Solo Delta'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 text-xs">
              <span className="text-slate-300">Delta Monitor Gain Boost</span>
              <div className="flex items-center gap-1.5 font-mono">
                {[0, 6, 12].map((db) => (
                  <button
                    key={db}
                    type="button"
                    onClick={() => onSetDeltaBoostDb(db)}
                    className={`px-2.5 py-1 border text-[11px] transition-colors ${
                      deltaBoostDb === db
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                        : 'border-[#1E2633] bg-[#0B0E14] text-slate-400 hover:text-white'
                    }`}
                  >
                    +{db} dB
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 4. Chunking Seams */}
        <section className="border border-[#1E2633] bg-[#0D1118] p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              04. Chunking Seams & Phase Continuity
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Weighted overlap-add (WOLA) Hann synthesis windows prevent boundary
              clicks and stereo wobble across chunk transitions.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="text-xs text-slate-300">STFT Window Size</div>
              <div className="flex gap-1.5 font-mono text-xs">
                {([1024, 2048] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onUpdateConfig({ fftSize: sz })}
                    className={`flex-1 py-2 border transition-colors ${
                      config.fftSize === sz
                        ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                        : 'border-[#1E2633] bg-[#0B0E14] text-slate-400 hover:text-white'
                    }`}
                  >
                    {sz} pt
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-slate-300">Overlap-Add Ratio</div>
              <div className="flex gap-1.5 font-mono text-xs">
                {([0.5, 0.75] as const).map((ov) => (
                  <button
                    key={ov}
                    type="button"
                    onClick={() => onUpdateConfig({ overlapRatio: ov })}
                    className={`flex-1 py-2 border transition-colors ${
                      config.overlapRatio === ov
                        ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                        : 'border-[#1E2633] bg-[#0B0E14] text-slate-400 hover:text-white'
                    }`}
                  >
                    {Math.round(ov * 100)}% Hop
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between p-3 border border-[#1E2633] bg-[#0B0E14] font-mono text-xs">
            <span className="text-slate-400">
              Measured WOLA Identity Seam Error
            </span>
            <span className="text-emerald-400 font-semibold">
              {result ? `${result.olaSeamMaxErrorDb.toFixed(1)} dB` : '--'} (Click-free)
            </span>
          </div>
        </section>

        {/* 5. Safety Caps */}
        <section className="border border-[#1E2633] bg-[#0D1118] p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              05. Per-Band Energy & Synthesis Safety Caps
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Hard-limits how much energy Stage 4 can strip and Stage 6 can synthesize
              per band so sparse intros and solo vocals remain full-bodied.
            </p>
          </div>

          {result && (
            <BandSafetyChart
              profiles={result.bandProfiles}
              maxAttenuationCapDb={config.maxAttenuationCapDb}
              maxSynthesisCapDb={config.maxSynthesisCapDb}
            />
          )}
        </section>
      </div>
    </div>
  );
};
