import React from 'react';
import { RotateCcw } from 'lucide-react';
import {
  PIPELINE_STAGE_DEFINITIONS,
  type PipelineConfig,
  type PipelineResult,
  type PipelineStageId,
  type TreatmentPresetId,
} from '../dsp/types';

interface StageSidebarProps {
  config: PipelineConfig;
  activePreset: TreatmentPresetId;
  selectedStage: PipelineStageId;
  onSelectStage: (id: PipelineStageId) => void;
  onSelectPreset: (preset: TreatmentPresetId) => void;
  onUpdateConfig: (patch: Partial<PipelineConfig>) => void;
  onResetConfig: () => void;
  result: PipelineResult | null;
}

function getStageEnabled(config: PipelineConfig, id: PipelineStageId): boolean {
  switch (id) {
    case 1:
      return config.enableStage1DeclipDc;
    case 2:
      return config.enableStage2StemSplit;
    case 3:
      return config.enableStage3PhaseTransient;
    case 4:
      return config.enableStage4ArtifactMask;
    case 5:
      return config.enableStage5Resonance;
    case 6:
      return config.enableStage6BweLimiter;
  }
}

function getStageToggleKey(id: PipelineStageId): keyof PipelineConfig {
  switch (id) {
    case 1:
      return 'enableStage1DeclipDc';
    case 2:
      return 'enableStage2StemSplit';
    case 3:
      return 'enableStage3PhaseTransient';
    case 4:
      return 'enableStage4ArtifactMask';
    case 5:
      return 'enableStage5Resonance';
    case 6:
      return 'enableStage6BweLimiter';
  }
}

function getStageMetricSummary(
  id: PipelineStageId,
  result: PipelineResult | null
): string {
  if (!result) return 'Waiting for signal';
  const t = result.stageTelemetry;
  switch (id) {
    case 1:
      return `${t.stage1ClippedSamplesRepaired} peaks rebuilt · DC ${t.stage1DcOffsetRemovedDb.toFixed(1)} dB`;
    case 2:
      return `4 stems · sum residual ${t.stage2StemSumResidualDb.toFixed(1)} dB`;
    case 3:
      return `Phase +${t.stage3PhaseCoherenceGainPct.toFixed(0)}% · Crest +${t.stage3TransientCrestGainDb.toFixed(1)} dB`;
    case 4:
      return `Mean -${t.stage4MeanMaskAttenuationDb.toFixed(1)} dB · ${t.stage4CapEngagements} cap hits`;
    case 5:
      return `${t.stage5ResonancesSuppressed} spikes tamed · max -${t.stage5PeakNotchDb.toFixed(1)} dB`;
    case 6:
      return `HF +${t.stage6BweHfGainDb.toFixed(1)} dB · Limiter -${t.stage6LimiterMaxGrDb.toFixed(1)} dB GR`;
  }
}

export const StageSidebar: React.FC<StageSidebarProps> = ({
  config,
  activePreset,
  selectedStage,
  onSelectStage,
  onSelectPreset,
  onUpdateConfig,
  onResetConfig,
  result,
}) => {
  const activeDef =
    PIPELINE_STAGE_DEFINITIONS.find((s) => s.id === selectedStage) ||
    PIPELINE_STAGE_DEFINITIONS[0];
  const activeEnabled = getStageEnabled(config, selectedStage);

  return (
    <aside className="w-full lg:w-[372px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#1E2633] bg-[#0D1118] flex flex-col">
      <div className="px-4 py-3 border-b border-[#1E2633] flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Fixed-Order Pipeline
          </h2>
          <p className="text-xs text-slate-400">
            Stem split before nonlinear reconstruction
          </p>
        </div>
        <button
          type="button"
          onClick={onResetConfig}
          aria-label="Reset pipeline parameters"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 border border-[#1E2633] hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reset
        </button>
      </div>

      {/* Treatment Profile Calibration Switcher */}
      <div className="px-4 py-2.5 border-b border-[#1E2633] bg-[#0B0E14] space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-400">
            Treatment Profile
          </span>
          <div
            role="group"
            aria-label="DSP treatment profile"
            className="inline-flex border border-[#1E2633] bg-[#090C11]"
          >
            {(
              [
                { id: 'metal_instrumental', label: 'Metal Instrumental' },
                { id: 'standard', label: 'Standard Mix' },
              ] as const
            ).map((preset, idx) => {
              const isSelected = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    idx > 0 ? 'border-l border-[#1E2633]' : ''
                  } ${
                    isSelected
                      ? 'bg-cyan-500/15 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-[11px] font-mono text-slate-400">
          {activePreset === 'metal_instrumental'
            ? '34 Hz chug-safe HPF · cymbal-safe mask · 7.5 dB cap'
            : '28 Hz sub HPF · balanced vocal/drum mask · 9.0 dB cap'}
        </p>
      </div>

      {/* Ordered 6-Stage Rack */}
      <div className="divide-y divide-[#1E2633]">
        {PIPELINE_STAGE_DEFINITIONS.map((stage) => {
          const isSelected = stage.id === selectedStage;
          const isEnabled = getStageEnabled(config, stage.id);
          const toggleKey = getStageToggleKey(stage.id);

          return (
            <div
              key={stage.id}
              className={`transition-colors ${
                isSelected ? 'bg-[#131A24]' : 'bg-transparent hover:bg-[#10151E]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => onSelectStage(stage.id)}
                  className="flex-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 min-w-0"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-xs ${
                        isSelected ? 'text-cyan-400 font-semibold' : 'text-slate-500'
                      }`}
                    >
                      0{stage.id}
                    </span>
                    <span
                      className={`text-sm font-medium truncate ${
                        isEnabled ? 'text-slate-100' : 'text-slate-500 line-through'
                      }`}
                    >
                      {stage.shortTitle}
                    </span>
                  </div>
                  <div className="mt-0.5 pl-6 text-[11px] font-mono text-slate-400 truncate">
                    {isEnabled ? getStageMetricSummary(stage.id, result) : 'Bypassed'}
                  </div>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={isEnabled}
                  aria-label={`Toggle stage ${stage.id} ${stage.shortTitle}`}
                  onClick={() =>
                    onUpdateConfig({ [toggleKey]: !isEnabled } as Partial<PipelineConfig>)
                  }
                  className={`px-2 py-1 text-[11px] font-mono border transition-colors whitespace-nowrap shrink-0 ${
                    isEnabled
                      ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                      : 'border-slate-700 bg-slate-900 text-slate-500'
                  }`}
                >
                  {isEnabled ? 'Active' : 'Bypass'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Stage Parameter Inspector */}
      <div className="p-4 border-t border-[#1E2633] bg-[#0B0E14] flex-1 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              {activeDef.title}
            </h3>
            <span className="text-[11px] font-mono text-slate-400">
              {activeEnabled ? 'Enabled' : 'Bypassed'}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {activeDef.purpose}
          </p>
          <p className="text-[11px] text-slate-400 leading-relaxed pt-1 border-t border-[#1E2633]/80">
            Order rule: {activeDef.orderRationale}
          </p>
        </div>

        {/* Stage-specific Controls */}
        <div className="space-y-3 pt-1">
          {selectedStage === 1 && (
            <>
              <SliderControl
                id="declip-threshold"
                label="De-clip Ceiling Threshold"
                value={config.declipThreshold}
                min={0.75}
                max={0.99}
                step={0.01}
                display={`${config.declipThreshold.toFixed(2)} FS`}
                onChange={(v) => onUpdateConfig({ declipThreshold: v })}
              />
              <SliderControl
                id="subsonic-cutoff"
                label="Sub-audible HPF Roll-off"
                value={config.subSonicCutoffHz}
                min={18}
                max={55}
                step={1}
                display={`${config.subSonicCutoffHz} Hz`}
                onChange={(v) => onUpdateConfig({ subSonicCutoffHz: v })}
              />
            </>
          )}

          {selectedStage === 2 && (
            <div className="space-y-2 text-xs text-slate-300">
              <div className="flex justify-between py-1.5 border-b border-[#1E2633]">
                <span className="text-slate-400">Partition Method</span>
                <span className="font-mono text-slate-200">
                  HPSS + Wiener Ratio Masks
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#1E2633]">
                <span className="text-slate-400">Stem Energy Sum Error</span>
                <span className="font-mono text-cyan-300">
                  {result
                    ? `${result.stageTelemetry.stage2StemSumResidualDb.toFixed(1)} dB`
                    : '--'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Select individual stems in the main viewport to solo Vocals, Drums,
                Bass, or Other and verify zero cross-stem smearing.
              </p>
            </div>
          )}

          {selectedStage === 3 && (
            <>
              <SliderControl
                id="phase-align"
                label="Harmonic Phase Alignment"
                value={config.phaseAlignAmount}
                min={0}
                max={1}
                step={0.05}
                display={`${Math.round(config.phaseAlignAmount * 100)}%`}
                onChange={(v) => onUpdateConfig({ phaseAlignAmount: v })}
              />
              <SliderControl
                id="drum-transient"
                label="Isolated Drum Attack Restore"
                value={config.drumTransientBoost}
                min={0}
                max={1}
                step={0.05}
                display={`${Math.round(config.drumTransientBoost * 100)}%`}
                onChange={(v) => onUpdateConfig({ drumTransientBoost: v })}
              />
            </>
          )}

          {selectedStage === 4 && (
            <>
              <SliderControl
                id="harmonic-mask"
                label="Harmonic Mask (Vocals / Other)"
                value={config.harmonicMaskStrength}
                min={0}
                max={1}
                step={0.02}
                display={`${Math.round(config.harmonicMaskStrength * 100)}%`}
                onChange={(v) => onUpdateConfig({ harmonicMaskStrength: v })}
              />
              <SliderControl
                id="percussive-mask"
                label="Percussive Mask (Drums / Hats)"
                value={config.percussiveMaskStrength}
                min={0}
                max={1}
                step={0.02}
                display={`${Math.round(config.percussiveMaskStrength * 100)}%`}
                onChange={(v) => onUpdateConfig({ percussiveMaskStrength: v })}
              />
              <SliderControl
                id="attenuation-cap"
                label="Max Attenuation Safety Cap"
                value={config.maxAttenuationCapDb}
                min={3}
                max={18}
                step={0.5}
                display={`-${config.maxAttenuationCapDb.toFixed(1)} dB`}
                onChange={(v) => onUpdateConfig({ maxAttenuationCapDb: v })}
              />
            </>
          )}

          {selectedStage === 5 && (
            <>
              <SliderControl
                id="resonance-sens"
                label="Dynamic Spike Sensitivity"
                value={config.resonanceSensitivity}
                min={0}
                max={1}
                step={0.02}
                display={`${Math.round(config.resonanceSensitivity * 100)}%`}
                onChange={(v) => onUpdateConfig({ resonanceSensitivity: v })}
              />
              <SliderControl
                id="resonance-ceil"
                label="Max Dynamic Notch Depth"
                value={config.resonanceCeilingDb}
                min={2}
                max={12}
                step={0.5}
                display={`-${config.resonanceCeilingDb.toFixed(1)} dB`}
                onChange={(v) => onUpdateConfig({ resonanceCeilingDb: v })}
              />
            </>
          )}

          {selectedStage === 6 && (
            <>
              <SliderControl
                id="bwe-strength"
                label="Bandwidth Extension Strength"
                value={config.bweStrength}
                min={0}
                max={1}
                step={0.02}
                display={`${Math.round(config.bweStrength * 100)}%`}
                onChange={(v) => onUpdateConfig({ bweStrength: v })}
              />
              <SliderControl
                id="hf-synth-cap"
                label="HF Synthesis Safety Cap"
                value={config.maxSynthesisCapDb}
                min={2}
                max={12}
                step={0.5}
                display={`+${config.maxSynthesisCapDb.toFixed(1)} dB`}
                onChange={(v) => onUpdateConfig({ maxSynthesisCapDb: v })}
              />
              <SliderControl
                id="tp-ceiling"
                label="True-Peak Limiter Ceiling"
                value={config.truePeakCeilingDb}
                min={-3.0}
                max={-0.1}
                step={0.1}
                display={`${config.truePeakCeilingDb.toFixed(1)} dBTP`}
                onChange={(v) => onUpdateConfig({ truePeakCeilingDb: v })}
              />
            </>
          )}
        </div>
      </div>
    </aside>
  );
};

interface SliderControlProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

const SliderControl: React.FC<SliderControlProps> = ({
  id,
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-xs">
      <label htmlFor={id} className="text-slate-300 font-medium">
        {label}
      </label>
      <span className="font-mono text-cyan-300">{display}</span>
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
