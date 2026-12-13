import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { encodeWavBlob } from '../dsp/metrics';
import type { PipelineResult } from '../dsp/types';

export type ExportBusTarget =
  | 'wet'
  | 'wet_matched'
  | 'delta'
  | 'dry'
  | 'vocals'
  | 'drums'
  | 'bass'
  | 'other';

interface ExportMenuProps {
  isOpen: boolean;
  onClose: () => void;
  result: PipelineResult;
  sourceName: string;
  defaultMatched: boolean;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function sanitizeBaseName(name: string): string {
  const withoutExt = name.replace(/\.[^/.]+$/, '');
  return (
    withoutExt
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'chainsaw-audio'
  );
}

export const ExportMenu: React.FC<ExportMenuProps> = ({
  isOpen,
  onClose,
  result,
  sourceName,
  defaultMatched,
}) => {
  const [target, setTarget] = useState<ExportBusTarget>(
    defaultMatched ? 'wet_matched' : 'wet'
  );
  const [bitDepth, setBitDepth] = useState<16 | 24>(24);

  if (!isOpen) return null;

  const numSamples = result.wetChannels[0]?.length ?? result.wet.length;
  const numChannels = result.channelCount;
  const estimatedBytes = 44 + numSamples * numChannels * (bitDepth / 8);
  const estimatedMb = estimatedBytes / (1024 * 1024);

  const getTargetChannels = (): Float32Array[] => {
    switch (target) {
      case 'wet':
        return result.wetChannels;
      case 'wet_matched':
        return result.wetMatchedChannels;
      case 'delta':
        return result.deltaChannels;
      case 'dry':
        return result.dryChannels;
      case 'vocals':
        return result.stemChannels.vocals;
      case 'drums':
        return result.stemChannels.drums;
      case 'bass':
        return result.stemChannels.bass;
      case 'other':
        return result.stemChannels.other;
    }
  };

  const handleDownload = () => {
    const channels = getTargetChannels();
    const blob = encodeWavBlob(channels, result.sampleRate, bitDepth);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = sanitizeBaseName(sourceName);
    const busSlug = target.replace('_', '-');
    a.download = `${base}-${busSlug}-${bitDepth}bit.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onClose();
  };

  const targetOptions: Array<{ id: ExportBusTarget; label: string }> = [
    { id: 'wet_matched', label: 'Restored Mix (LUFS-Matched)' },
    { id: 'wet', label: 'Restored Mix (Raw Output)' },
    { id: 'delta', label: 'Delta Residual (Artifacts Only)' },
    { id: 'vocals', label: 'Isolated Stem: Vocals' },
    { id: 'drums', label: 'Isolated Stem: Drums' },
    { id: 'bass', label: 'Isolated Stem: Bass' },
    { id: 'other', label: 'Isolated Stem: Other' },
    { id: 'dry', label: 'Original Input (Dry)' },
  ];

  return (
    <div
      role="dialog"
      aria-label="Export full-length WAV audio"
      className="fixed inset-0 z-50 flex items-start justify-end bg-black/50 pt-16 px-4 md:px-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm border border-[#1E2633] bg-[#0D1118] p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1E2633] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Export Full-Length WAV
            </h2>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
              {numChannels === 2 ? 'Stereo (2ch)' : 'Mono (1ch)'} ·{' '}
              {(result.sampleRate / 1000).toFixed(1)} kHz ·{' '}
              {formatDuration(result.durationSec)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="p-1.5 text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="export-bus-select"
            className="block text-xs font-medium text-slate-300"
          >
            Output Stream / Stem
          </label>
          <select
            id="export-bus-select"
            value={target}
            onChange={(e) => setTarget(e.target.value as ExportBusTarget)}
            className="w-full bg-[#090C11] border border-[#1E2633] px-3 py-2 text-xs text-slate-100 focus-visible:outline-none focus-visible:border-cyan-500"
          >
            {targetOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-300">PCM Bit Depth</div>
          <div className="grid grid-cols-2 gap-2 font-mono text-xs">
            {([24, 16] as const).map((bits) => (
              <button
                key={bits}
                type="button"
                onClick={() => setBitDepth(bits)}
                className={`py-2 px-3 border transition-colors ${
                  bitDepth === bits
                    ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-[#1E2633] bg-[#090C11] text-slate-400 hover:text-white'
                }`}
              >
                {bits}-bit PCM
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[#1E2633] text-xs font-mono text-slate-400">
          <span>Full File Size</span>
          <span className="text-slate-200">
            {estimatedMb >= 1
              ? `${estimatedMb.toFixed(1)} MB`
              : `${Math.round(estimatedBytes / 1024)} KB`}
          </span>
        </div>

        <button
          type="button"
          onClick={handleDownload}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Download Full WAV ({bitDepth}-bit)
        </button>
      </div>
    </div>
  );
};
