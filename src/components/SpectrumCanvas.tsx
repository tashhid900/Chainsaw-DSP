import React, { useEffect, useRef, useState } from 'react';
import type { MonitorMode, PipelineResult, StemId } from '../dsp/types';

export type CanvasViewMode = 'spectrogram' | 'waveform' | 'mask_overlay';

interface SpectrumCanvasProps {
  result: PipelineResult | null;
  monitorMode: MonitorMode;
  activeStem: StemId;
  viewMode: CanvasViewMode;
  playheadSec: number;
  onSeek: (sec: number) => void;
}

// Calibrated scientific Cyan-Amber-Obsidian color ramp for spectrograms
function dbToSpectrogramColor(db: number, mode: MonitorMode): [number, number, number] {
  // Normalize -84 dB .. -4 dB to 0..1
  const norm = Math.max(0, Math.min(1, (db + 84) / 80));
  if (mode === 'delta') {
    // Amber-copper highlight for removed artifacts
    const r = Math.round(9 + norm * 238);
    const g = Math.round(12 + Math.pow(norm, 1.45) * 148);
    const b = Math.round(17 + Math.pow(norm, 2.2) * 35);
    return [r, g, b];
  }
  // Obsidian -> Deep Slate -> Calibrated Cyan -> Warm White highlight
  if (norm < 0.35) {
    const t = norm / 0.35;
    return [
      Math.round(9 + t * 10),
      Math.round(12 + t * 34),
      Math.round(17 + t * 62),
    ];
  }
  if (norm < 0.72) {
    const t = (norm - 0.35) / 0.37;
    return [
      Math.round(19 - t * 13),
      Math.round(46 + t * 136),
      Math.round(79 + t * 133),
    ];
  }
  const t = (norm - 0.72) / 0.28;
  return [
    Math.round(6 + t * 235),
    Math.round(182 + t * 68),
    Math.round(212 + t * 40),
  ];
}

function maskDbToColor(db: number): [number, number, number] {
  // -18 dB (attenuated, amber/crimson) .. 0 dB (neutral slate) .. +12 dB (BWE synthesis, cyan)
  if (db < -0.25) {
    const t = Math.min(1, Math.abs(db) / 14);
    return [
      Math.round(22 + t * 223),
      Math.round(28 + t * 130),
      Math.round(38 - t * 26),
    ];
  }
  if (db > 0.25) {
    const t = Math.min(1, db / 10);
    return [
      Math.round(22 - t * 16),
      Math.round(28 + t * 158),
      Math.round(38 + t * 178),
    ];
  }
  return [22, 28, 38];
}

export const SpectrumCanvas: React.FC<SpectrumCanvasProps> = ({
  result,
  monitorMode,
  activeStem,
  viewMode,
  playheadSec,
  onSeek,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    timeSec: number;
    freqHz: number;
    valueLabel: string;
    xPct: number;
    yPct: number;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !result) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width));
    const height = Math.max(220, Math.floor(rect.height));

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Clear canvas
    ctx.fillStyle = '#0B0E14';
    ctx.fillRect(0, 0, width, height);

    const padLeft = 52;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);

    if (viewMode === 'spectrogram' || viewMode === 'mask_overlay') {
      const { frames, bins, dryDb, wetDb, deltaDb, maskGainDb } =
        result.spectrogram;
      const sourceArr =
        viewMode === 'mask_overlay'
          ? maskGainDb
          : monitorMode === 'dry'
          ? dryDb
          : monitorMode === 'delta'
          ? deltaDb
          : wetDb;

      // Render offscreen image buffer for crisp pixel mapping
      const off = document.createElement('canvas');
      off.width = frames;
      off.height = bins;
      const offCtx = off.getContext('2d');
      if (offCtx) {
        const img = offCtx.createImageData(frames, bins);
        for (let f = 0; f < frames; f++) {
          for (let b = 0; b < bins; b++) {
            const val = sourceArr[f * bins + b];
            const [r, g, bl] =
              viewMode === 'mask_overlay'
                ? maskDbToColor(val)
                : dbToSpectrogramColor(val, monitorMode);
            // Invert y so low freqs sit at bottom
            const py = bins - 1 - b;
            const pIdx = (py * frames + f) * 4;
            img.data[pIdx] = r;
            img.data[pIdx + 1] = g;
            img.data[pIdx + 2] = bl;
            img.data[pIdx + 3] = 255;
          }
        }
        offCtx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(off, padLeft, padTop, plotW, plotH);
      }

      // Draw frequency grid lines
      const freqTicks = [250, 1000, 3000, 8000, 14000];
      const nyquist = result.sampleRate / 2;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      for (const freq of freqTicks) {
        const linearFrac = Math.min(1, freq / nyquist);
        const mappedFrac = Math.pow(linearFrac, 1 / 1.35);
        const y = padTop + plotH * (1 - mappedFrac);

        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();

        ctx.fillStyle = '#94A3B8';
        const label = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
        ctx.fillText(label, padLeft - 6, y);
      }
    } else {
      // Waveform view (Dry ghost vs active Monitor / Stem waveform)
      const activeBuffer =
        activeStem !== 'all'
          ? result.stems[activeStem]
          : monitorMode === 'dry'
          ? result.dry
          : monitorMode === 'delta'
          ? result.delta
          : monitorMode === 'reference' && result.cleanReference
          ? result.cleanReference
          : result.wetMatched;

      const dryBuf = result.dry;
      const midY = padTop + plotH / 2;
      const ampScale = plotH * 0.44;

      // Center zero line & ±0.5 guides
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      for (const offset of [-0.5, 0, 0.5]) {
        const y = midY - offset * ampScale;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
      }

      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText('+0.5', padLeft - 6, midY - 0.5 * ampScale);
      ctx.fillText('0.0', padLeft - 6, midY);
      ctx.fillText('-0.5', padLeft - 6, midY + 0.5 * ampScale);

      const cols = Math.floor(plotW);
      const step = Math.max(1, Math.floor(activeBuffer.length / cols));

      // Ghost Dry envelope behind when viewing Wet/Delta/Stem
      if (monitorMode !== 'dry' || activeStem !== 'all') {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
        for (let x = 0; x < cols; x++) {
          const start = Math.floor((x / cols) * dryBuf.length);
          const end = Math.min(dryBuf.length, start + step);
          let min = 0;
          let max = 0;
          for (let i = start; i < end; i++) {
            const v = dryBuf[i];
            if (v < min) min = v;
            if (v > max) max = v;
          }
          const yTop = midY - max * ampScale;
          const yBot = midY - min * ampScale;
          ctx.fillRect(padLeft + x, yTop, 1, Math.max(1, yBot - yTop));
        }
      }

      // Active waveform envelope
      ctx.fillStyle =
        monitorMode === 'delta' && activeStem === 'all'
          ? '#F59E0B'
          : activeStem !== 'all'
          ? '#38BDF8'
          : '#06B6D4';

      for (let x = 0; x < cols; x++) {
        const start = Math.floor((x / cols) * activeBuffer.length);
        const end = Math.min(activeBuffer.length, start + step);
        let min = 0;
        let max = 0;
        for (let i = start; i < end; i++) {
          const v = activeBuffer[i];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        const yTop = midY - max * ampScale;
        const yBot = midY - min * ampScale;
        ctx.fillRect(padLeft + x, yTop, 1, Math.max(1, yBot - yTop));
      }
    }

    // Time axis ticks
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#94A3B8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const numTimeTicks = 5;
    for (let t = 0; t <= numTimeTicks; t++) {
      const frac = t / numTimeTicks;
      const x = padLeft + frac * plotW;
      const sec = frac * result.durationSec;
      ctx.fillText(`${sec.toFixed(1)}s`, x, padTop + plotH + 7);
    }

    // Plot border
    ctx.strokeStyle = '#1E2633';
    ctx.lineWidth = 1;
    ctx.strokeRect(padLeft, padTop, plotW, plotH);

    // Playhead cursor
    if (result.durationSec > 0) {
      const pFrac = Math.max(0, Math.min(1, playheadSec / result.durationSec));
      const px = padLeft + pFrac * plotW;
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, padTop);
      ctx.lineTo(px, padTop + plotH);
      ctx.stroke();
    }

    ctx.restore();
  }, [result, monitorMode, activeStem, viewMode, playheadSec]);

  const handlePointer = (e: React.MouseEvent<HTMLCanvasElement>, shouldSeek: boolean) => {
    if (!result || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const padLeft = 52;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = Math.max(10, rect.width - padLeft - padRight);
    const plotH = Math.max(10, rect.height - padTop - padBottom);

    const x = e.clientX - rect.left - padLeft;
    const y = e.clientY - rect.top - padTop;

    if (x < 0 || x > plotW || y < 0 || y > plotH) {
      setHoverInfo(null);
      return;
    }

    const timeFrac = x / plotW;
    const timeSec = timeFrac * result.durationSec;
    if (shouldSeek) {
      onSeek(timeSec);
    }

    const yFrac = 1 - y / plotH;
    const freqHz = Math.pow(yFrac, 1.35) * (result.sampleRate / 2);

    const { frames, bins, dryDb, wetDb, deltaDb, maskGainDb } = result.spectrogram;
    const fIdx = Math.min(frames - 1, Math.floor(timeFrac * frames));
    const bIdx = Math.min(bins - 1, Math.floor(yFrac * bins));
    const valIdx = fIdx * bins + bIdx;

    let valueLabel = '';
    if (viewMode === 'mask_overlay') {
      const g = maskGainDb[valIdx];
      valueLabel = `${g >= 0 ? '+' : ''}${g.toFixed(1)} dB mask`;
    } else {
      const db =
        monitorMode === 'dry'
          ? dryDb[valIdx]
          : monitorMode === 'delta'
          ? deltaDb[valIdx]
          : wetDb[valIdx];
      valueLabel = `${db.toFixed(1)} dBFS`;
    }

    setHoverInfo({
      timeSec,
      freqHz,
      valueLabel,
      xPct: ((e.clientX - rect.left) / rect.width) * 100,
      yPct: ((e.clientY - rect.top) / rect.height) * 100,
    });
  };

  return (
    <div className="relative w-full h-full min-h-[260px] select-none">
      <canvas
        ref={canvasRef}
        data-testid="spectrum-canvas"
        onClick={(e) => handlePointer(e, true)}
        onMouseMove={(e) => handlePointer(e, false)}
        onMouseLeave={() => setHoverInfo(null)}
        className="w-full h-full block cursor-crosshair rounded-sm"
      />
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-10 px-2.5 py-1.5 bg-[#090C11]/95 border border-slate-700 text-[11px] font-mono text-slate-200 whitespace-nowrap"
          style={{
            left: `${Math.min(78, Math.max(6, hoverInfo.xPct + 2))}%`,
            top: `${Math.max(4, hoverInfo.yPct - 12)}%`,
          }}
        >
          <span>{hoverInfo.timeSec.toFixed(2)}s</span>
          <span className="text-slate-500 mx-1.5">·</span>
          <span>
            {viewMode === 'waveform'
              ? 'Amplitude'
              : hoverInfo.freqHz >= 1000
              ? `${(hoverInfo.freqHz / 1000).toFixed(2)} kHz`
              : `${Math.round(hoverInfo.freqHz)} Hz`}
          </span>
          {viewMode !== 'waveform' && (
            <>
              <span className="text-slate-500 mx-1.5">·</span>
              <span className="text-cyan-300">{hoverInfo.valueLabel}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
