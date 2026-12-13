import React, { useState } from 'react';
import {
  DEFAULT_DISRUPTOR_CONFIG,
  SPECTRAL_DISRUPTOR_PRESETS,
  type DisruptorPlacement,
  type DisruptorPresetId,
  type MonitorMode,
  type PipelineResult,
  type SpectralDisruptorConfig,
} from '../dsp/types';
import { SpectrumCanvas, type CanvasViewMode } from './SpectrumCanvas';

interface SpectralDisruptorViewProps {
  disruptor: SpectralDisruptorConfig;
  result: PipelineResult | null;
  monitorMode: MonitorMode;
  playheadSec: number;
  onSeek: (sec: number) => void;
  onUpdateDisruptor: (patch: Partial<SpectralDisruptorConfig>) => void;
  onSetMonitorMode: (mode: MonitorMode) => void;
  onOpenStudio: () => void;
}

const PRESET_LIST: Array<{
  id: DisruptorPresetId;
  label: string;
  desc: string;
}> = [
  {
    id: 'djent_glitch',
    label: 'Metal Djent Glitch',
    desc: 'Rhythmic sweeping comb teeth + harmonic bin shear (+3 bins) + transient freeze.',
  },
  {
    id: 'codec_annihilator',
    label: 'Codec Annihilator',
    desc: 'Heavy upper-mid chirp injection + dispersive phase scatter for restoration stress tests.',
  },
  {
    id: 'phase_vortex',
    label: 'Phase Vortex',
    desc: 'Deep nonlinear phase dispersion (-2 bin shift) + sweeping resonant spectral notches.',
  },
  {
    id: 'off',
    label: 'Bypass (Clean)',
    desc: 'Bit-exact bypass with zero STFT disruption applied.',
  },
];

export const SpectralDisruptorView: React.FC<SpectralDisruptorViewProps> = ({
  disruptor,
  result,
  monitorMode,
  playheadSec,
  onSeek,
  onUpdateDisruptor,
  onSetMonitorMode,
  onOpenStudio,
}) => {
  const [canvasView, setCanvasView] = useState<CanvasViewMode>('spectrogram');

  const applyPreset = (id: DisruptorPresetId) => {
    const preset = SPECTRAL_DISRUPTOR_PRESETS[id];
    onUpdateDisruptor({
      ...preset,
      placement:
        id === 'codec_annihilator'
          ? 'pre_pipeline'
          : id === 'djent_glitch' || id === 'phase_vortex'
          ? 'post_pipeline'
          : disruptor.placement,
    });
  };

  const setPlacement = (placement: DisruptorPlacement) => {
    onUpdateDisruptor({ placement });
  };

  const binsAffected = result?.stageTelemetry.disruptorBinsAffected ?? 0;
  const combNullDb = result?.stageTelemetry.disruptorCombNullDb ?? 0;
  const phaseRad = result?.stageTelemetry.disruptorPhaseDispersionRad ?? 0;

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0">
      {/* Left Control Rack */}
      <aside className="w-full lg:w-[372px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#1E2633] bg-[#0D1118] flex flex-col">
        <div className="px-4 py-3 border-b border-[#1E2633] flex items-center justify-between gap-3">
          <div>
            <h1 className="text-sm font-semibold text-slate-100">
              Spectral Disruptor
            </h1>
            <p className="text-xs text-slate-400">
              STFT phase scatter, comb sweep & harmonic shear
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={disruptor.enabled}
            aria-label="Toggle Spectral Disruptor"
            onClick={() => {
              if (!disruptor.enabled && disruptor.mix === 0) {
                applyPreset('djent_glitch');
              } else {
                onUpdateDisruptor({ enabled: !disruptor.enabled });
              }
            }}
            className={`px-2.5 py-1 text-[11px] font-mono border transition-colors whitespace-nowrap shrink-0 ${
              disruptor.enabled
                ? 'border-amber-500/70 bg-amber-500/15 text-amber-200'
                : 'border-[#1E2633] bg-[#090C11] text-slate-400 hover:text-white'
            }`}
          >
            {disruptor.enabled ? 'Active' : 'Bypassed'}
          </button>
        </div>

        {/* Routing Placement */}
        <div className="px-4 py-3 border-b border-[#1E2633] bg-[#0B0E14] space-y-2">
          <div className="text-xs font-medium text-slate-300">
            Signal Chain Placement
          </div>
          <div
            role="group"
            aria-label="Spectral disruptor placement"
            className="grid grid-cols-2 border border-[#1E2633] bg-[#090C11]"
          >
            <button
              type="button"
              onClick={() => setPlacement('post_pipeline')}
              className={`py-1.5 px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                disruptor.placement === 'post_pipeline'
                  ? 'bg-amber-500/15 text-amber-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Post-Pipeline (FX)
            </button>
            <button
              type="button"
              onClick={() => setPlacement('pre_pipeline')}
              className={`py-1.5 px-2 text-[11px] font-medium border-l border-[#1E2633] transition-colors whitespace-nowrap ${
                disruptor.placement === 'pre_pipeline'
                  ? 'bg-cyan-500/15 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Pre-Pipeline (Stress)
            </button>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {disruptor.placement === 'post_pipeline'
              ? 'Applied after Stage 6 BWE (before True-Peak Limiter) for glitch Metal sound design.'
              : 'Injected before Stage 1 De-clip so Stages 1–6 actively repair the disrupted audio.'}
          </p>
        </div>

        {/* 1-Click Presets */}
        <div className="px-4 py-3 border-b border-[#1E2633] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              Disruption Profiles
            </span>
            <button
              type="button"
              onClick={() => onUpdateDisruptor(DEFAULT_DISRUPTOR_CONFIG)}
              className="text-[11px] font-mono text-slate-400 hover:text-slate-200"
            >
              Reset
            </button>
          </div>
          <div className="divide-y divide-[#1E2633] border border-[#1E2633] bg-[#090C11]">
            {PRESET_LIST.map((p) => {
              const active =
                disruptor.preset === p.id &&
                (p.id === 'off' ? !disruptor.enabled : disruptor.enabled);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`w-full text-left px-3 py-2 transition-colors ${
                    active
                      ? 'bg-amber-500/10'
                      : 'bg-transparent hover:bg-[#10151E]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-medium ${
                        active ? 'text-amber-200' : 'text-slate-200'
                      }`}
                    >
                      {p.label}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {active ? 'Selected' : 'Load'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400 leading-snug">
                    {p.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* STFT Parameter Sliders */}
        <div className="p-4 space-y-3 flex-1 bg-[#0B0E14]">
          <DisruptorSlider
            id="disruptor-mix"
            label="Spectral Disruptor Mix"
            value={disruptor.mix}
            min={0}
            max={1}
            step={0.02}
            display={`${Math.round(disruptor.mix * 100)}%`}
            onChange={(v) =>
              onUpdateDisruptor({ mix: v, enabled: v > 0 ? true : disruptor.enabled })
            }
          />
          <DisruptorSlider
            id="disruptor-phase"
            label="Dispersive Phase Scatter"
            value={disruptor.phaseScatter}
            min={0}
            max={1}
            step={0.02}
            display={`${Math.round(disruptor.phaseScatter * 100)}%`}
            onChange={(v) =>
              onUpdateDisruptor({ phaseScatter: v, enabled: true })
            }
          />
          <DisruptorSlider
            id="disruptor-comb"
            label="Sweeping Spectral Comb"
            value={disruptor.combDepth}
            min={0}
            max={1}
            step={0.02}
            display={`${Math.round(disruptor.combDepth * 100)}%`}
            onChange={(v) =>
              onUpdateDisruptor({ combDepth: v, enabled: true })
            }
          />
          <DisruptorSlider
            id="disruptor-shear"
            label="Harmonic Bin Shear (>700 Hz)"
            value={disruptor.binShear}
            min={-12}
            max={12}
            step={1}
            display={`${disruptor.binShear > 0 ? '+' : ''}${disruptor.binShear} bins`}
            onChange={(v) =>
              onUpdateDisruptor({ binShear: v, enabled: true })
            }
          />
          <DisruptorSlider
            id="disruptor-freeze"
            label="Spectral Freeze / Stutter"
            value={disruptor.spectralFreeze}
            min={0}
            max={1}
            step={0.02}
            display={`${Math.round(disruptor.spectralFreeze * 100)}%`}
            onChange={(v) =>
              onUpdateDisruptor({ spectralFreeze: v, enabled: true })
            }
          />
          <DisruptorSlider
            id="disruptor-shimmer"
            label="Chirp & Shimmer Inject"
            value={disruptor.shimmerInject}
            min={0}
            max={1}
            step={0.02}
            display={`${Math.round(disruptor.shimmerInject * 100)}%`}
            onChange={(v) =>
              onUpdateDisruptor({ shimmerInject: v, enabled: true })
            }
          />
        </div>
      </aside>

      {/* Right Analyzer & Telemetry */}
      <section className="flex-1 flex flex-col min-w-0 bg-[#090C11]">
        <div className="px-5 py-3 border-b border-[#1E2633] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Disruptor analyzer view"
              className="inline-flex border border-[#1E2633] bg-[#0D1118]"
            >
              {(
                [
                  { id: 'spectrogram', label: 'Spectrogram' },
                  { id: 'waveform', label: 'Waveform' },
                  { id: 'mask_overlay', label: 'Spectral Mask Gain' },
                ] as const
              ).map((v, idx) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setCanvasView(v.id)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    idx > 0 ? 'border-l border-[#1E2633]' : ''
                  } ${
                    canvasView === v.id
                      ? 'bg-[#161E2B] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                onSetMonitorMode(monitorMode === 'delta' ? 'wet' : 'delta')
              }
              className={`px-2.5 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                monitorMode === 'delta'
                  ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                  : 'border-[#1E2633] bg-[#0D1118] text-slate-300 hover:text-white'
              }`}
            >
              {monitorMode === 'delta' ? 'Monitoring Delta' : 'Inspect Delta'}
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenStudio}
            className="px-3 py-1.5 text-xs font-medium border border-[#1E2633] bg-[#0D1118] text-cyan-300 hover:border-cyan-500/60 transition-colors whitespace-nowrap"
          >
            Inspect 6-Stage Restoration →
          </button>
        </div>

        <div className="p-4 flex-1 min-h-[300px] flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 mb-2">
            <span>
              {!disruptor.enabled
                ? 'Spectral Disruptor Bypassed — Clean 6-Stage Restoration Output'
                : disruptor.placement === 'post_pipeline'
                ? 'Post-Pipeline Master Disruptor Active (Time-Frequency Spectrogram)'
                : 'Pre-Pipeline Stress Input Active — Stages 1–6 Countering Disruption'}
            </span>
            <span className="font-mono text-[11px] text-amber-300">
              {disruptor.enabled
                ? `Mix ${Math.round(disruptor.mix * 100)}% · Shear ${
                    disruptor.binShear > 0 ? '+' : ''
                  }${disruptor.binShear} bins`
                : 'Bypass'}
            </span>
          </div>
          <div className="flex-1 min-h-[280px] border border-[#1E2633] bg-[#0B0E14]">
            <SpectrumCanvas
              result={result}
              monitorMode={monitorMode}
              activeStem="all"
              viewMode={canvasView}
              playheadSec={playheadSec}
              onSeek={onSeek}
            />
          </div>
        </div>

        {result && (
          <div className="grid grid-cols-2 md:grid-cols-4 border-t border-[#1E2633] divide-y md:divide-y-0 md:divide-x divide-[#1E2633] bg-[#0D1118]">
            <div className="px-4 py-3 space-y-1">
              <div className="text-[11px] font-medium text-slate-400">
                STFT Bins Disrupted
              </div>
              <div className="text-lg font-semibold font-mono text-amber-300">
                {binsAffected.toLocaleString()}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {disruptor.enabled ? disruptor.placement.replace('_', '-') : 'Bypassed'}
              </div>
            </div>
            <div className="px-4 py-3 space-y-1">
              <div className="text-[11px] font-medium text-slate-400">
                Comb Notch Null
              </div>
              <div className="text-lg font-semibold font-mono text-slate-100">
                {combNullDb.toFixed(1)} dB
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                Freeze {Math.round(disruptor.spectralFreeze * 100)}%
              </div>
            </div>
            <div className="px-4 py-3 space-y-1">
              <div className="text-[11px] font-medium text-slate-400">
                Mean Phase Dispersion
              </div>
              <div className="text-lg font-semibold font-mono text-cyan-300">
                {phaseRad.toFixed(2)} rad
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                Scatter {Math.round(disruptor.phaseScatter * 100)}%
              </div>
            </div>
            <div className="px-4 py-3 space-y-1">
              <div className="text-[11px] font-medium text-slate-400">
                True-Peak Protected Output
              </div>
              <div className="text-lg font-semibold font-mono text-slate-100">
                {result.wetMatchedMetrics.lufs.toFixed(1)} LUFS
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                Peak {result.wetMetrics.truePeakDb.toFixed(1)} dBTP
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

interface DisruptorSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

const DisruptorSlider: React.FC<DisruptorSliderProps> = ({
  id,
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-xs">
      <label htmlFor={id} className="text-slate-300 font-medium">
        {label}
      </label>
      <span className="font-mono text-amber-300">{display}</span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="studio-slider w-full"
    />
  </div>
);
