import React from 'react';
import { PIPELINE_STAGE_DEFINITIONS, type ArchitectureMode } from '../dsp/types';

interface ArchitectureViewProps {
  architectureMode: ArchitectureMode;
  onSelectMode: (mode: ArchitectureMode) => void;
  onReturnToStudio: () => void;
}

export const ArchitectureView: React.FC<ArchitectureViewProps> = ({
  architectureMode,
  onSelectMode,
  onReturnToStudio,
}) => {
  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-10">
      <section className="space-y-3 border-b border-[#1E2633] pb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100 text-balance">
          Modular Stem-First Pipeline vs. Single-Pass Models
        </h1>
        <p className="text-sm text-slate-300 max-w-3xl leading-relaxed">
          Single-pass end-to-end neural networks routinely smear cymbal transients
          while attempting to suppress harmonic vocal artifacts. Splitting into
          Vocals, Drums, Bass, and Other first allows each stage to apply targeted
          time-frequency rules without corrupting unrelated instruments—while
          deferring nonlinear harmonic extension and limiting to the final stage.
        </p>
      </section>

      {/* Key Architecture Trade-Offs Table */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Architecture Trade-Off Matrix
            </h2>
            <p className="text-xs text-slate-400">
              Switch between Option A and Option B directly to compare live spectral
              masking and bandwidth extension on the active track.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onSelectMode('classic_masks');
                onReturnToStudio();
              }}
              className={`px-3.5 py-2 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                architectureMode === 'classic_masks'
                  ? 'border-cyan-500 bg-cyan-500/15 text-cyan-200'
                  : 'border-[#1E2633] bg-[#10151E] text-slate-300 hover:text-white'
              }`}
            >
              Activate Option A (Classic DSP)
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectMode('neural_reconstruct');
                onReturnToStudio();
              }}
              className={`px-3.5 py-2 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                architectureMode === 'neural_reconstruct'
                  ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                  : 'border-[#1E2633] bg-[#10151E] text-slate-300 hover:text-white'
              }`}
            >
              Activate Option B (Heavy Neural)
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-[#1E2633] bg-[#0D1118]">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#1E2633] bg-[#10151E] text-xs font-mono text-slate-400">
                <th className="py-3 px-4 font-medium w-44">Design Choice</th>
                <th className="py-3 px-4 font-medium">
                  Option A: Classic DSP + Small Masks
                  {architectureMode === 'classic_masks' && (
                    <span className="ml-2 text-cyan-400">· Active</span>
                  )}
                </th>
                <th className="py-3 px-4 font-medium">
                  Option B: Heavy Neural Reconstruction
                  {architectureMode === 'neural_reconstruct' && (
                    <span className="ml-2 text-amber-400">· Active</span>
                  )}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2633] text-slate-300">
              <tr>
                <td className="py-3.5 px-4 font-medium text-slate-200">Strength</td>
                <td className="py-3.5 px-4">
                  Fast, predictable, preserves authentic musical detail and transient snap
                </td>
                <td className="py-3.5 px-4">
                  Rebuilds missing high-frequency air and severe low-bitrate codec damage
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-4 font-medium text-slate-200">Main Risk</td>
                <td className="py-3.5 px-4">
                  Leaves deep dispersive phase or severe chirp damage partially behind
                </td>
                <td className="py-3.5 px-4">
                  Can hallucinate new metallic shimmer or watery spectral artifacts
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-4 font-medium text-slate-200">
                  Compute Target
                </td>
                <td className="py-3.5 px-4 font-mono text-xs text-slate-200">
                  Runs smoothly on CPU or browser WebAssembly / TypedArrays
                </td>
                <td className="py-3.5 px-4 font-mono text-xs text-slate-200">
                  Needs GPU inference (local worker or cloud queue) for full neural nets
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-4 font-medium text-slate-200">
                  Best Role in App
                </td>
                <td className="py-3.5 px-4">
                  Default pass for shimmer, hiss, narrowband resonance, and phase drift
                </td>
                <td className="py-3.5 px-4">
                  Optional toggle for heavily degraded, band-limited, or damaged tracks
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Fixed-Order 6-Stage Sequence Justification */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-100">
          Recommended Fixed-Order Execution Chain
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {PIPELINE_STAGE_DEFINITIONS.map((stage) => (
            <div
              key={stage.id}
              className="border border-[#1E2633] bg-[#0D1118] p-4 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-mono text-slate-400">
                <span>Stage 0{stage.id}</span>
                <span>{stage.stemScope}</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-100">
                {stage.shortTitle}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {stage.purpose}
              </p>
              <p className="text-[11px] text-cyan-300/90 pt-2 border-t border-[#1E2633] leading-relaxed">
                {stage.orderRationale}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
