import React from 'react';
import type { BandMaskProfile } from '../dsp/types';

interface BandSafetyChartProps {
  profiles: BandMaskProfile[];
  maxAttenuationCapDb: number;
  maxSynthesisCapDb: number;
}

export const BandSafetyChart: React.FC<BandSafetyChartProps> = ({
  profiles,
  maxAttenuationCapDb,
  maxSynthesisCapDb,
}) => {
  const maxScaleDb = 18;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-slate-400">
        <span>Band Energy Strip vs. Safety Caps</span>
        <span className="font-mono text-slate-300 whitespace-nowrap">
          Strip Cap -{maxAttenuationCapDb.toFixed(1)} dB · Synth Cap +
          {maxSynthesisCapDb.toFixed(1)} dB
        </span>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1">
        {profiles.map((band) => {
          const attenPct = Math.min(
            100,
            (band.avgAttenuationDb / maxScaleDb) * 100
          );
          const synthPct = Math.min(
            100,
            (band.avgSynthesisDb / maxScaleDb) * 100
          );
          const capLinePct = Math.min(
            100,
            (maxAttenuationCapDb / maxScaleDb) * 100
          );

          return (
            <div
              key={band.label}
              className="flex flex-col items-center border border-[#1E2633] bg-[#0B0E14] px-2 py-2.5"
            >
              <div className="relative w-full h-24 flex items-end justify-center gap-1.5 border-b border-[#1E2633] pb-1">
                {/* Safety Cap Threshold Line */}
                <div
                  className="absolute left-0 right-0 border-t border-dashed border-amber-400/70 pointer-events-none"
                  style={{ bottom: `${capLinePct}%` }}
                  title={`Attenuation safety cap: -${maxAttenuationCapDb} dB`}
                />
                {/* Attenuation Bar */}
                <div
                  className="w-3 bg-amber-500/80 transition-all duration-150"
                  style={{ height: `${Math.max(4, attenPct)}%` }}
                  title={`Mean attenuation: -${band.avgAttenuationDb.toFixed(2)} dB`}
                />
                {/* Synthesis Bar */}
                <div
                  className="w-3 bg-cyan-500/80 transition-all duration-150"
                  style={{ height: `${Math.max(4, synthPct)}%` }}
                  title={`Mean HF synthesis: +${band.avgSynthesisDb.toFixed(2)} dB`}
                />
              </div>
              <span className="mt-2 text-[11px] font-mono text-slate-200 whitespace-nowrap">
                {band.label}
              </span>
              <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                -{band.avgAttenuationDb.toFixed(1)} / +{band.avgSynthesisDb.toFixed(1)} dB
              </span>
              <span className="text-[10px] font-mono text-amber-400/90 whitespace-nowrap">
                Cap {band.capHitPct.toFixed(0)}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
