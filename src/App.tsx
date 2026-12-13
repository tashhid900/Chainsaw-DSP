import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, Upload } from 'lucide-react';
import { decodeFullAudioFile, StudioAudioEngine } from './audio/player';
import { ArchitectureView } from './components/ArchitectureView';
import { BandSafetyChart } from './components/BandSafetyChart';
import { ChainsawLogo } from './components/ChainsawLogo';
import { ExportMenu } from './components/ExportMenu';
import { PitfallsView } from './components/PitfallsView';
import {
  SpectrumCanvas,
  type CanvasViewMode,
} from './components/SpectrumCanvas';
import { StageSidebar } from './components/StageSidebar';
import { SpectralDisruptorView } from './components/SpectralDisruptorView';
import {
  runFullLengthPipelineAsync,
  type ChunkProgress,
} from './dsp/chunkProcessor';
import { runRestorationPipeline } from './dsp/pipeline';
import {
  generateTrainingPair,
  SYNTHETIC_TRAINING_PAIRS,
} from './dsp/testSignals';
import {
  DEFAULT_DISRUPTOR_CONFIG,
  DEFAULT_PIPELINE_CONFIG,
  METAL_INSTRUMENTAL_PIPELINE_CONFIG,
  SPECTRAL_DISRUPTOR_PRESETS,
  type MonitorMode,
  type PipelineConfig,
  type PipelineResult,
  type PipelineStageId,
  type SpectralDisruptorConfig,
  type StemId,
  type TreatmentPresetId,
} from './dsp/types';

type WorkspaceTab = 'studio' | 'disruptor' | 'architecture' | 'pitfalls';

interface LoadedSource {
  id: string;
  label: string;
  channels: Float32Array[];
  sampleRate: number;
  cleanReference: Float32Array | null;
  isCustomUpload: boolean;
}

const INITIAL_SPEC =
  SYNTHETIC_TRAINING_PAIRS.find((p) => p.id === 'metal-thrash-chug') ??
  SYNTHETIC_TRAINING_PAIRS[0];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [activePreset, setActivePreset] = useState<TreatmentPresetId>(
    'metal_instrumental'
  );
  const [config, setConfig] = useState<PipelineConfig>(
    METAL_INSTRUMENTAL_PIPELINE_CONFIG
  );
  const [selectedStage, setSelectedStage] = useState<PipelineStageId>(1);
  const [selectedPairId, setSelectedPairId] = useState<string>(INITIAL_SPEC.id);

  const [source, setSource] = useState<LoadedSource>(() => {
    const pair = generateTrainingPair(INITIAL_SPEC);
    return {
      id: INITIAL_SPEC.id,
      label: INITIAL_SPEC.title,
      channels: [pair.degraded],
      sampleRate: pair.sampleRate,
      cleanReference: pair.clean,
      isCustomUpload: false,
    };
  });

  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [chunkProgress, setChunkProgress] = useState<ChunkProgress | null>(null);
  const [result, setResult] = useState<PipelineResult | null>(() => {
    const pair = generateTrainingPair(INITIAL_SPEC);
    return runRestorationPipeline(
      pair.degraded,
      pair.sampleRate,
      METAL_INSTRUMENTAL_PIPELINE_CONFIG,
      pair.clean
    );
  });

  const [monitorMode, setMonitorMode] = useState<MonitorMode>('wet');
  const [activeStem, setActiveStem] = useState<StemId>('all');
  const [canvasView, setCanvasView] = useState<CanvasViewMode>('spectrogram');
  const [deltaBoostDb, setDeltaBoostDb] = useState<number>(6);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);

  const audioEngineRef = useRef<StudioAudioEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rafRef = useRef<number | null>(null);

  if (!audioEngineRef.current && typeof window !== 'undefined') {
    audioEngineRef.current = new StudioAudioEngine();
  }

  // Re-run DSP pipeline cleanly (supports full-length multi-chunk stereo tracks)
  useEffect(() => {
    const controller = new AbortController();
    setIsProcessing(true);
    setChunkProgress(null);

    const timer = window.setTimeout(() => {
      void runFullLengthPipelineAsync(
        source.channels,
        source.sampleRate,
        config,
        source.cleanReference,
        (prog) => {
          if (!controller.signal.aborted) {
            setChunkProgress(prog);
          }
        },
        controller.signal
      )
        .then((next) => {
          if (controller.signal.aborted) return;
          setResult(next);
          setIsProcessing(false);
          setChunkProgress(null);
          audioEngineRef.current?.loadResult(next, config.lufsMatchEnabled);
        })
        .catch((err) => {
          if ((err as Error)?.name === 'AbortError') return;
          setIsProcessing(false);
          setChunkProgress(null);
        });
    }, 35);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [source, config]);

  // Keep audio routing synced instantaneously when monitor/stem/LUFS changes
  useEffect(() => {
    audioEngineRef.current?.setRouting(
      monitorMode,
      activeStem,
      config.lufsMatchEnabled,
      result,
      deltaBoostDb
    );
  }, [monitorMode, activeStem, config.lufsMatchEnabled, result, deltaBoostDb]);

  // Playhead animation loop
  useEffect(() => {
    const tick = () => {
      if (audioEngineRef.current?.getPlaying()) {
        setPlayheadSec(audioEngineRef.current.getCurrentTime());
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };
    if (isPlaying) {
      rafRef.current = window.requestAnimationFrame(tick);
    }
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.dispose();
    };
  }, []);

  const handleUpdateConfig = useCallback((patch: Partial<PipelineConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectPreset = useCallback((preset: TreatmentPresetId) => {
    setActivePreset(preset);
    const base =
      preset === 'metal_instrumental'
        ? METAL_INSTRUMENTAL_PIPELINE_CONFIG
        : DEFAULT_PIPELINE_CONFIG;
    setConfig((prev) => ({
      ...base,
      architectureMode: prev.architectureMode,
      lufsMatchEnabled: prev.lufsMatchEnabled,
      disruptor: prev.disruptor ?? DEFAULT_DISRUPTOR_CONFIG,
    }));
  }, []);

  const handleUpdateDisruptor = useCallback(
    (patch: Partial<SpectralDisruptorConfig>) => {
      setConfig((prev) => ({
        ...prev,
        disruptor: {
          ...(prev.disruptor ?? DEFAULT_DISRUPTOR_CONFIG),
          ...patch,
        },
      }));
    },
    []
  );

  const handleSelectPair = useCallback((pairId: string) => {
    const spec = SYNTHETIC_TRAINING_PAIRS.find((p) => p.id === pairId);
    if (!spec) return;
    setUploadError(null);
    setSelectedPairId(pairId);
    const pair = generateTrainingPair(spec);
    setSource({
      id: spec.id,
      label: spec.title,
      channels: [pair.degraded],
      sampleRate: pair.sampleRate,
      cleanReference: pair.clean,
      isCustomUpload: false,
    });
    setPlayheadSec(0);
  }, []);

  const loadUploadedFile = useCallback(
    async (file: File) => {
      setUploadError(null);
      try {
        const decoded = await decodeFullAudioFile(file);
        setSource({
          id: `upload-${file.name}-${Date.now()}`,
          label: file.name,
          channels: decoded.channels,
          sampleRate: decoded.sampleRate,
          cleanReference: null,
          isCustomUpload: true,
        });
        if (monitorMode === 'reference') {
          setMonitorMode('wet');
        }
        setPlayheadSec(0);
      } catch {
        setUploadError(
          'Could not decode audio file. Please upload a valid WAV, MP3, FLAC, OGG, or M4A file.'
        );
      }
    },
    [monitorMode]
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadUploadedFile(file);
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await loadUploadedFile(file);
    }
  };

  const handleTogglePlay = () => {
    const engine = audioEngineRef.current;
    if (!engine || !result) return;
    if (isPlaying) {
      engine.pause();
      setIsPlaying(false);
    } else {
      engine.loadResult(result, config.lufsMatchEnabled);
      engine.setRouting(
        monitorMode,
        activeStem,
        config.lufsMatchEnabled,
        result,
        deltaBoostDb
      );
      engine.play(playheadSec);
      setIsPlaying(true);
    }
  };

  const handleSeek = (sec: number) => {
    setPlayheadSec(sec);
    audioEngineRef.current?.seek(sec);
  };

  const activeSpecSummary = useMemo(() => {
    if (source.isCustomUpload) {
      const len = source.channels[0]?.length ?? 0;
      const dur = len / source.sampleRate;
      const mins = Math.floor(dur / 60);
      const secs = Math.floor(dur % 60);
      const durLabel = `${String(mins).padStart(2, '0')}:${String(secs).padStart(
        2,
        '0'
      )}`;
      const chLabel = source.channels.length === 2 ? 'Stereo' : 'Mono';
      return `${durLabel} · ${(source.sampleRate / 1000).toFixed(
        1
      )} kHz · ${chLabel} · Full File`;
    }
    const spec = SYNTHETIC_TRAINING_PAIRS.find((p) => p.id === selectedPairId);
    if (!spec) return '';
    return spec.genre === 'metal_instrumental'
      ? `${spec.bpm ?? 170} BPM · ${spec.tuning ?? 'Standard'} · ${spec.flawSummary}`
      : spec.flawSummary;
  }, [source, selectedPairId]);

  const metalPairs = useMemo(
    () => SYNTHETIC_TRAINING_PAIRS.filter((p) => p.genre === 'metal_instrumental'),
    []
  );
  const generalPairs = useMemo(
    () => SYNTHETIC_TRAINING_PAIRS.filter((p) => p.genre === 'general'),
    []
  );

  const activeModeLabel =
    config.architectureMode === 'classic_masks'
      ? 'Option A · Classic DSP + Small Masks'
      : 'Option B · Heavy Neural Reconstruction';

  return (
    <div
      className={`min-h-screen bg-[#090C11] text-slate-100 flex flex-col transition-colors ${
        isDraggingFile ? 'ring-2 ring-inset ring-cyan-400' : ''
      }`}
      data-monitor={monitorMode}
      data-architecture={config.architectureMode}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Bar Contract: 3 zones separated by gap-8 on desktop */}
      <header className="border-b border-[#1E2633] bg-[#0B0E14] px-4 md:px-6 py-3 flex items-center justify-between gap-4 md:gap-8">
        <button
          type="button"
          onClick={() => setActiveTab('studio')}
          className="inline-flex items-center gap-2.5 text-base md:text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
        >
          <ChainsawLogo className="w-8 h-5 shrink-0" />
          <span>Chainsaw DSP</span>
        </button>

        <nav
          aria-label="Primary workspace navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          {(
            [
              { id: 'studio', label: 'Pipeline Studio' },
              { id: 'disruptor', label: 'Spectral Disruptor' },
              { id: 'architecture', label: 'Architecture' },
              { id: 'pitfalls', label: 'Pitfall Guardrails' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-cyan-400 text-slate-100'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            disabled={!result}
            className="inline-flex items-center gap-2 px-3.5 md:px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export WAV
          </button>
        </div>
      </header>

      {/* Mobile Navigation Strip */}
      <nav
        aria-label="Mobile workspace navigation"
        className="flex md:hidden border-b border-[#1E2633] bg-[#0B0E14] px-4 gap-4 text-xs font-medium overflow-x-auto"
      >
        {(
          [
            { id: 'studio', label: 'Pipeline Studio' },
            { id: 'disruptor', label: 'Spectral Disruptor' },
            { id: 'architecture', label: 'Architecture' },
            { id: 'pitfalls', label: 'Pitfall Guardrails' },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-cyan-400 text-slate-100'
                  : 'border-transparent text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Workspace Transport & Calibration Toolbar */}
      <div className="border-b border-[#1E2633] bg-[#0D1118] px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Source & Upload */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <label htmlFor="source-pair-select" className="sr-only">
            Select training audio pair
          </label>
          <select
            id="source-pair-select"
            value={source.isCustomUpload ? 'custom' : selectedPairId}
            onChange={(e) => {
              if (e.target.value !== 'custom') {
                handleSelectPair(e.target.value);
              }
            }}
            className="bg-[#090C11] border border-[#1E2633] text-xs font-medium text-slate-200 px-2.5 py-1.5 max-w-[260px] sm:max-w-[300px] truncate focus-visible:outline-none focus-visible:border-cyan-500"
          >
            <optgroup label="Metal Instrumental Training Pairs">
              {metalPairs.map((pair) => (
                <option key={pair.id} value={pair.id}>
                  {pair.title}
                </option>
              ))}
            </optgroup>
            <optgroup label="General Mix Training Pairs">
              {generalPairs.map((pair) => (
                <option key={pair.id} value={pair.id}>
                  {pair.title}
                </option>
              ))}
            </optgroup>
            {source.isCustomUpload && (
              <option value="custom">Uploaded: {source.label}</option>
            )}
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 border border-[#1E2633] bg-[#090C11] hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Load Audio
          </button>
        </div>

        {/* Architecture Toggle + Transport + Loudness-Matched A/B/Delta */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Architecture Option A / B Toggle */}
          <div
            role="group"
            aria-label="Architecture reconstruction mode"
            className="inline-flex border border-[#1E2633] bg-[#090C11]"
          >
            <button
              type="button"
              onClick={() =>
                handleUpdateConfig({ architectureMode: 'classic_masks' })
              }
              className={`px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                config.architectureMode === 'classic_masks'
                  ? 'bg-cyan-500/15 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Option A: Classic DSP
            </button>
            <button
              type="button"
              onClick={() =>
                handleUpdateConfig({ architectureMode: 'neural_reconstruct' })
              }
              className={`px-2.5 py-1.5 text-xs font-medium border-l border-[#1E2633] transition-colors whitespace-nowrap shrink-0 ${
                config.architectureMode === 'neural_reconstruct'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Option B: Heavy Neural
            </button>
          </div>

          {/* Transport */}
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={isPlaying ? 'Pause audio playback' : 'Play audio playback'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-cyan-500/50 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {isPlaying ? 'Pause' : 'Play'}
            <span className="font-mono text-[11px] text-cyan-300/90 ml-1">
              {playheadSec.toFixed(2)}s
            </span>
          </button>

          {/* Monitor Mode (A/B + Delta + Reference) */}
          <div
            role="group"
            aria-label="Audio monitor bus"
            className="inline-flex border border-[#1E2633] bg-[#090C11]"
          >
            {(
              [
                { id: 'wet', label: 'Wet' },
                { id: 'dry', label: 'Dry' },
                { id: 'delta', label: 'Delta' },
                ...(source.cleanReference
                  ? [{ id: 'reference' as const, label: 'Clean Ref' }]
                  : []),
              ] as const
            ).map((item, idx) => {
              const active = monitorMode === item.id && activeStem === 'all';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveStem('all');
                    setMonitorMode(item.id);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    idx > 0 ? 'border-l border-[#1E2633]' : ''
                  } ${
                    active
                      ? item.id === 'delta'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* LUFS-Matched A/B Lock */}
          <button
            type="button"
            role="switch"
            aria-checked={config.lufsMatchEnabled}
            onClick={() =>
              handleUpdateConfig({ lufsMatchEnabled: !config.lufsMatchEnabled })
            }
            className={`px-2.5 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
              config.lufsMatchEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-[#1E2633] bg-[#090C11] text-slate-400'
            }`}
          >
            {config.lufsMatchEnabled
              ? `LUFS Match (${
                  result
                    ? `${result.lufsMatchGainDb >= 0 ? '+' : ''}${result.lufsMatchGainDb.toFixed(1)} dB`
                    : '0.0 dB'
                })`
              : 'LUFS Unmatched'}
          </button>
        </div>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="bg-rose-950/50 border-b border-rose-500/40 px-6 py-2 text-xs text-rose-200"
        >
          {uploadError}
        </div>
      )}

      {/* Main Content Area */}
      {activeTab === 'studio' && (
        <main className="flex-1 flex flex-col lg:flex-row min-h-0">
          <StageSidebar
            config={config}
            activePreset={activePreset}
            selectedStage={selectedStage}
            onSelectStage={setSelectedStage}
            onSelectPreset={handleSelectPreset}
            onUpdateConfig={handleUpdateConfig}
            onResetConfig={() =>
              handleSelectPreset(activePreset)
            }
            result={result}
          />

          <section className="flex-1 flex flex-col min-w-0 bg-[#090C11]">
            {/* Viewport Sub-toolbar: Canvas View Mode + Stem Solo */}
            <div className="px-5 py-3 border-b border-[#1E2633] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Analyzer visualization view"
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
                <span className="hidden sm:inline text-xs font-mono text-slate-400 ml-2">
                  {isProcessing
                    ? chunkProgress && chunkProgress.totalChunks > 1
                      ? `Processing chunk ${chunkProgress.completedChunks}/${chunkProgress.totalChunks} (${chunkProgress.percent}%)`
                      : 'Recalculating DSP…'
                    : activeModeLabel}
                </span>
              </div>

              {/* Stage 2 Stem Solo Bar */}
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <span className="text-xs text-slate-400 mr-1 whitespace-nowrap">
                  Stem Solo:
                </span>
                {(
                  [
                    { id: 'all', label: 'Full Mix' },
                    { id: 'vocals', label: 'Vocals' },
                    { id: 'drums', label: 'Drums' },
                    { id: 'bass', label: 'Bass' },
                    { id: 'other', label: 'Other' },
                  ] as const
                ).map((stem) => {
                  const active = activeStem === stem.id;
                  const share =
                    stem.id !== 'all' && result
                      ? result.stemMetrics.find((m) => m.id === stem.id)
                          ?.energySharePct
                      : null;
                  return (
                    <button
                      key={stem.id}
                      type="button"
                      onClick={() => {
                        setActiveStem(stem.id);
                        if (stem.id !== 'all') {
                          setCanvasView('waveform');
                        }
                      }}
                      className={`px-2.5 py-1 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                          : 'border-[#1E2633] bg-[#0D1118] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {stem.label}
                      {share !== null && share !== undefined && (
                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                          {share.toFixed(0)}%
                        </span>
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    const current = config.disruptor ?? DEFAULT_DISRUPTOR_CONFIG;
                    if (!current.enabled) {
                      handleUpdateDisruptor({
                        ...SPECTRAL_DISRUPTOR_PRESETS.djent_glitch,
                        placement: 'post_pipeline',
                      });
                    } else {
                      handleUpdateDisruptor({ enabled: false });
                    }
                  }}
                  className={`ml-1 px-2.5 py-1 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                    config.disruptor?.enabled
                      ? 'border-amber-500/70 bg-amber-500/15 text-amber-200'
                      : 'border-[#1E2633] bg-[#0D1118] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Disruptor: {config.disruptor?.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* Primary Canvas Stage */}
            <div className="p-4 flex-1 min-h-[290px] flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 mb-2">
                <span>
                  {activeStem !== 'all'
                    ? `Isolated Stem · ${activeStem.toUpperCase()} (Stage 2 Wiener Partition)`
                    : canvasView === 'mask_overlay'
                    ? 'Time-Frequency Adaptive Mask & HF Extension Gain (dB)'
                    : monitorMode === 'delta'
                    ? 'Artifact-Only Delta Residual (Dry − Wet)'
                    : monitorMode === 'dry'
                    ? 'Degraded Input Signal (Dry)'
                    : monitorMode === 'reference'
                    ? 'Clean Studio Ground Truth'
                    : 'Restored Output (6-Stage Fixed-Order Pipeline)'}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {activeSpecSummary}
                </span>
              </div>
              <div className="flex-1 min-h-[260px] border border-[#1E2633] bg-[#0B0E14]">
                <SpectrumCanvas
                  result={result}
                  monitorMode={monitorMode}
                  activeStem={activeStem}
                  viewMode={canvasView}
                  playheadSec={playheadSec}
                  onSeek={handleSeek}
                />
              </div>
            </div>

            {/* Quantitative Metrics Strip (Tabular Numerals) */}
            {result && (
              <div className="grid grid-cols-2 md:grid-cols-4 border-t border-b border-[#1E2633] divide-y md:divide-y-0 md:divide-x divide-[#1E2633] bg-[#0D1118]">
                <MetricBlock
                  label="Dry Input"
                  primary={`${result.dryMetrics.lufs.toFixed(1)} LUFS`}
                  secondary={`Peak ${result.dryMetrics.truePeakDb.toFixed(1)} dBTP · Roll-off ${(
                    result.dryMetrics.spectralRolloffHz / 1000
                  ).toFixed(1)} kHz`}
                />
                <MetricBlock
                  label={
                    config.lufsMatchEnabled
                      ? 'Wet Output (LUFS-Matched)'
                      : 'Wet Output (Raw)'
                  }
                  primary={`${(config.lufsMatchEnabled
                    ? result.wetMatchedMetrics.lufs
                    : result.wetMetrics.lufs
                  ).toFixed(1)} LUFS`}
                  accent="cyan"
                  secondary={`Peak ${result.wetMetrics.truePeakDb.toFixed(
                    1
                  )} dBTP · Roll-off ${(
                    result.wetMetrics.spectralRolloffHz / 1000
                  ).toFixed(1)} kHz`}
                />
                <MetricBlock
                  label="Delta Artifacts Removed"
                  primary={`${result.deltaMetrics.rmsDb.toFixed(1)} dBFS`}
                  accent="amber"
                  secondary={`Crest ${result.deltaMetrics.crestFactorDb.toFixed(
                    1
                  )} dB · ${result.stageTelemetry.stage5ResonancesSuppressed} resonances`}
                />
                <MetricBlock
                  label={
                    result.wetMatchedMetrics.snrVsCleanDb !== null
                      ? 'Ground-Truth Accuracy'
                      : 'OLA Chunk Seam Error'
                  }
                  primary={
                    result.wetMatchedMetrics.snrVsCleanDb !== null
                      ? `${result.wetMatchedMetrics.snrVsCleanDb.toFixed(2)} dB SNR`
                      : `${result.olaSeamMaxErrorDb.toFixed(1)} dB`
                  }
                  secondary={
                    result.wetMatchedMetrics.lsdVsCleanDb !== null
                      ? `LSD ${result.wetMatchedMetrics.lsdVsCleanDb.toFixed(
                          2
                        )} dB (Dry ${result.dryMetrics.lsdVsCleanDb?.toFixed(2)} dB)`
                      : `${config.fftSize}pt · ${Math.round(
                          config.overlapRatio * 100
                        )}% overlap · ${result.processingTimeMs} ms`
                  }
                />
              </div>
            )}

            {/* Bottom Diagnostic Tray: Per-Band Safety Caps & Chunking Telemetry */}
            {result && (
              <div className="p-4 bg-[#0B0E14] space-y-3">
                <BandSafetyChart
                  profiles={result.bandProfiles}
                  maxAttenuationCapDb={config.maxAttenuationCapDb}
                  maxSynthesisCapDb={config.maxSynthesisCapDb}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E2633] text-[11px] font-mono text-slate-400">
                  <span>
                    WOLA Seam Error: {result.olaSeamMaxErrorDb.toFixed(1)} dB ({config.fftSize}
                    -pt Hann · {Math.round(config.overlapRatio * 100)}% overlap)
                  </span>
                  <span>
                    Pass Latency: {result.processingTimeMs} ms · Stem Residual:{' '}
                    {result.stageTelemetry.stage2StemSumResidualDb.toFixed(1)} dB
                  </span>
                </div>
              </div>
            )}
          </section>
        </main>
      )}

      {activeTab === 'disruptor' && (
        <main className="flex-1 flex flex-col min-h-0 bg-[#090C11]">
          <SpectralDisruptorView
            disruptor={config.disruptor ?? DEFAULT_DISRUPTOR_CONFIG}
            result={result}
            monitorMode={monitorMode}
            playheadSec={playheadSec}
            onSeek={handleSeek}
            onUpdateDisruptor={handleUpdateDisruptor}
            onSetMonitorMode={(mode) => {
              setActiveStem('all');
              setMonitorMode(mode);
            }}
            onOpenStudio={() => setActiveTab('studio')}
          />
        </main>
      )}

      {activeTab === 'architecture' && (
        <main className="flex-1 bg-[#090C11]">
          <ArchitectureView
            architectureMode={config.architectureMode}
            onSelectMode={(mode) =>
              handleUpdateConfig({ architectureMode: mode })
            }
            onReturnToStudio={() => setActiveTab('studio')}
          />
        </main>
      )}

      {activeTab === 'pitfalls' && (
        <main className="flex-1 bg-[#090C11]">
          <PitfallsView
            config={config}
            selectedPairId={selectedPairId}
            isCustomUpload={source.isCustomUpload}
            result={result}
            monitorMode={monitorMode}
            deltaBoostDb={deltaBoostDb}
            onSelectPair={handleSelectPair}
            onUpdateConfig={handleUpdateConfig}
            onSetMonitorMode={(mode) => {
              setActiveStem('all');
              setMonitorMode(mode);
            }}
            onSetDeltaBoostDb={setDeltaBoostDb}
          />
        </main>
      )}

      {result && (
        <ExportMenu
          isOpen={isExportOpen}
          onClose={() => setIsExportOpen(false)}
          result={result}
          sourceName={source.label}
          defaultMatched={config.lufsMatchEnabled}
        />
      )}
    </div>
  );
}

interface MetricBlockProps {
  label: string;
  primary: string;
  secondary: string;
  accent?: 'cyan' | 'amber';
}

const MetricBlock: React.FC<MetricBlockProps> = ({
  label,
  primary,
  secondary,
  accent,
}) => (
  <div className="px-4 py-3 space-y-1">
    <div className="text-[11px] font-medium text-slate-400">{label}</div>
    <div
      className={`text-lg font-semibold font-mono ${
        accent === 'cyan'
          ? 'text-cyan-300'
          : accent === 'amber'
          ? 'text-amber-300'
          : 'text-slate-100'
      }`}
    >
      {primary}
    </div>
    <div className="text-[11px] font-mono text-slate-400 truncate">
      {secondary}
    </div>
  </div>
);
