import { computeIstft, computeStft } from './fft';
import type { SyntheticTrackSpec } from './types';

export const SYNTHETIC_TRAINING_PAIRS: SyntheticTrackSpec[] = [
  {
    id: 'codec-vocal-mix',
    title: 'Vocal + Acoustic Mix — Codec Shimmer & Clipping',
    subtitle: '4.5s · 44.1 kHz · Ground-Truth Pair #01',
    genre: 'general',
    bpm: 120,
    flawSummary:
      'Hard peak clipping, +DC bias & 18 Hz rumble, 2.8 kHz codec chirp, 11.5 kHz band-limit',
    durationSec: 4.5,
    sampleRate: 44100,
    degradation: {
      clipDrive: 1.48,
      dcOffset: 0.045,
      rumbleLevel: 0.08,
      phaseSmearAmount: 0.45,
      codecShimmerLevel: 0.14,
      resonanceFreqHz: 3150,
      resonanceGainDb: 9.5,
      bandLimitHz: 11500,
      sparseIntroSec: 0.7,
    },
  },
  {
    id: 'severe-neural-chirp',
    title: 'Dense Synth & Drums — Severe Phase Smear & Chirp',
    subtitle: '4.5s · 44.1 kHz · Ground-Truth Pair #02',
    genre: 'general',
    bpm: 120,
    flawSummary:
      'Heavy dispersive phase smear, watery spectral tails, 4.6 kHz whistle, 9.2 kHz roll-off',
    durationSec: 4.5,
    sampleRate: 44100,
    degradation: {
      clipDrive: 1.25,
      dcOffset: -0.025,
      rumbleLevel: 0.06,
      phaseSmearAmount: 0.88,
      codecShimmerLevel: 0.24,
      resonanceFreqHz: 4600,
      resonanceGainDb: 12.0,
      bandLimitHz: 9200,
      sparseIntroSec: 0.4,
    },
  },
  {
    id: 'sparse-solo-vocal',
    title: 'Sparse Intro & Solo Vocal — Hollow-Mask Edge Case',
    subtitle: '4.5s · 44.1 kHz · Ground-Truth Pair #03',
    genre: 'general',
    bpm: 120,
    flawSummary:
      '1.6s quiet breathy intro testing safety caps against hollowing + 5.8 kHz sibilant spike',
    durationSec: 4.5,
    sampleRate: 44100,
    degradation: {
      clipDrive: 1.12,
      dcOffset: 0.03,
      rumbleLevel: 0.11,
      phaseSmearAmount: 0.35,
      codecShimmerLevel: 0.16,
      resonanceFreqHz: 5800,
      resonanceGainDb: 10.5,
      bandLimitHz: 10500,
      sparseIntroSec: 1.6,
    },
  },
  {
    id: 'metal-thrash-chug',
    title: 'Metal Instrumental — Thrash Riff & Double-Kick',
    subtitle: '4.5s · 44.1 kHz · 170 BPM · E Standard · Metal Pair #01',
    genre: 'metal_instrumental',
    bpm: 170,
    tuning: 'E Standard',
    flawSummary:
      'High-gain palm-muted guitars + 16th double-kick + bright china cymbals; codec cymbal swirl, brickwall clip, 4.4 kHz fizz',
    durationSec: 4.5,
    sampleRate: 44100,
    degradation: {
      clipDrive: 1.42,
      dcOffset: 0.035,
      rumbleLevel: 0.09,
      phaseSmearAmount: 0.62,
      codecShimmerLevel: 0.21,
      resonanceFreqHz: 4400,
      resonanceGainDb: 11.0,
      bandLimitHz: 10200,
      sparseIntroSec: 0.0,
    },
  },
  {
    id: 'metal-prog-djent',
    title: 'Metal Instrumental — Prog Djent & Clean Intro Drop',
    subtitle: '4.5s · 44.1 kHz · 140 BPM · Drop F# · Metal Pair #02',
    genre: 'metal_instrumental',
    bpm: 140,
    tuning: 'Drop F# (8-String)',
    flawSummary:
      '1.2s clean ambient intro to syncopated Drop-F# drop; dispersive transient smear, +DC rumble, 8.8 kHz band-limit',
    durationSec: 4.5,
    sampleRate: 44100,
    degradation: {
      clipDrive: 1.28,
      dcOffset: -0.04,
      rumbleLevel: 0.12,
      phaseSmearAmount: 0.82,
      codecShimmerLevel: 0.18,
      resonanceFreqHz: 3350,
      resonanceGainDb: 10.0,
      bandLimitHz: 8800,
      sparseIntroSec: 1.2,
    },
  },
  {
    id: 'metal-melodeath-lead',
    title: 'Metal Instrumental — Harmonized Twin-Lead & Blast Beat',
    subtitle: '4.5s · 44.1 kHz · 185 BPM · D Standard · Metal Pair #03',
    genre: 'metal_instrumental',
    bpm: 185,
    tuning: 'D Standard',
    flawSummary:
      'Harmonized twin-lead thirds + blast-beat snare/cymbal wall; heavy upper-mid codec chirp, 3.6 kHz whistle, clipped peaks',
    durationSec: 4.5,
    sampleRate: 44100,
    degradation: {
      clipDrive: 1.36,
      dcOffset: 0.025,
      rumbleLevel: 0.07,
      phaseSmearAmount: 0.72,
      codecShimmerLevel: 0.25,
      resonanceFreqHz: 3650,
      resonanceGainDb: 11.5,
      bandLimitHz: 9600,
      sparseIntroSec: 0.25,
    },
  },
];

// Deterministic PRNG for reproducible training pairs
function createPrng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function synthesizeGeneralClean(
  spec: SyntheticTrackSpec,
  rand: () => number
): Float32Array {
  const { sampleRate, durationSec, degradation } = spec;
  const n = Math.floor(sampleRate * durationSec);
  const clean = new Float32Array(n);

  const beatSec = 0.5;
  const introSamples = Math.floor(degradation.sparseIntroSec * sampleRate);

  const vocalNotes = [
    261.63, 293.66, 329.63, 392.0, 349.23, 329.63, 293.66, 261.63,
  ];
  const bassNotes = [65.41, 65.41, 87.31, 98.0, 73.42, 73.42, 98.0, 65.41];

  let vocalPhase = 0;
  let bassPhase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const beatIdx = Math.floor(t / beatSec);
    const beatPos = t - beatIdx * beatSec;
    const introGain = i < introSamples ? 0.32 : 1.0;

    // 1. Vocal stem
    const vFreq =
      vocalNotes[beatIdx % vocalNotes.length] *
      (1 + 0.008 * Math.sin(2 * Math.PI * 5.2 * t));
    vocalPhase += (2 * Math.PI * vFreq) / sampleRate;
    const phraseEnv = Math.sin(Math.PI * Math.min(1, beatPos / 0.46));
    const vocal =
      (0.55 * Math.sin(vocalPhase) +
        0.35 * Math.sin(2 * vocalPhase + 0.2) +
        0.24 * Math.sin(3 * vocalPhase + 0.5) +
        0.16 * Math.sin(5 * vocalPhase) +
        0.09 * Math.sin(8 * vocalPhase)) *
      0.24 *
      phraseEnv *
      (i < introSamples ? 0.65 : 1.0);

    // 2. Drums stem
    let drums = 0;
    if (i >= introSamples) {
      const isKick = beatIdx % 2 === 0;
      if (isKick && beatPos < 0.18) {
        const kickFreq = 52 + 120 * Math.exp(-beatPos * 38);
        const kickEnv = Math.exp(-beatPos * 19);
        drums += 0.42 * kickEnv * Math.sin(2 * Math.PI * kickFreq * beatPos);
      }
      const isSnare = beatIdx % 2 === 1;
      if (isSnare && beatPos < 0.14) {
        const snareEnv = Math.exp(-beatPos * 26);
        const body = Math.sin(2 * Math.PI * 195 * beatPos) * 0.22;
        const snap = (rand() * 2 - 1) * 0.34;
        drums += snareEnv * (body + snap);
      }
      const eighthPos = t % (beatSec / 2);
      if (eighthPos < 0.045) {
        const hatEnv = Math.exp(-eighthPos * 85);
        const noise = rand() * 2 - 1;
        drums +=
          hatEnv * 0.16 * (noise * 0.7 + Math.sin(2 * Math.PI * 9800 * t) * 0.3);
      }
    }

    // 3. Bass stem
    let bass = 0;
    if (i >= introSamples) {
      const bFreq = bassNotes[beatIdx % bassNotes.length];
      bassPhase += (2 * Math.PI * bFreq) / sampleRate;
      const bassEnv = Math.exp(-beatPos * 3.5);
      bass =
        (0.72 * Math.sin(bassPhase) + 0.22 * Math.sin(2 * bassPhase)) *
        0.24 *
        bassEnv;
    }

    // 4. Other stem
    const padEnv = introGain * 0.11;
    const pad =
      padEnv *
      (Math.sin(2 * Math.PI * 523.25 * t) * 0.45 +
        Math.sin(2 * Math.PI * 659.25 * t) * 0.35 +
        Math.sin(2 * Math.PI * 783.99 * t) * 0.28 +
        Math.sin(2 * Math.PI * 12400 * t) *
          0.08 *
          (0.5 + 0.5 * Math.sin(2 * Math.PI * 1.5 * t)));

    clean[i] = Math.max(-0.92, Math.min(0.92, vocal + drums + bass + pad));
  }

  return clean;
}

/**
 * Generates clean high-density Metal instrumental studio audio:
 * - High-gain palm-muted power-chord rhythm guitars (tube-style tanh saturation + 4x12 cab rolloff)
 * - Harmonized minor/Phrygian lead guitars (replacing vocal formant band in Stage 2)
 * - Fast double-kick / blast-beat drums + dense metallic crash/china cymbals
 * - Clanky pick-attack metal bass
 */
function synthesizeMetalInstrumentalClean(
  spec: SyntheticTrackSpec,
  rand: () => number
): Float32Array {
  const { sampleRate, durationSec, degradation } = spec;
  const n = Math.floor(sampleRate * durationSec);
  const clean = new Float32Array(n);

  const bpm = spec.bpm ?? 170;
  const beatSec = 60 / bpm;
  const sixteenthSec = beatSec / 4;
  const introSamples = Math.floor(degradation.sparseIntroSec * sampleRate);

  // Variant riff pitch tables
  const isDjent = spec.id === 'metal-prog-djent';
  const isMelodeath = spec.id === 'metal-melodeath-lead';

  // Root riff frequencies (Hz): E1=41.2/82.4, F#1=46.25, D2=73.42
  const riffRoots = isDjent
    ? [46.25, 46.25, 51.91, 46.25, 61.74, 46.25, 55.0, 49.0]
    : isMelodeath
    ? [73.42, 73.42, 87.31, 98.0, 77.78, 73.42, 110.0, 98.0]
    : [82.41, 82.41, 98.0, 82.41, 110.0, 92.5, 82.41, 73.42];

  // Lead melody (Phrygian / Harmonic minor)
  const leadNotes = isMelodeath
    ? [293.66, 349.23, 392.0, 440.0, 466.16, 440.0, 392.0, 349.23]
    : isDjent
    ? [369.99, 440.0, 493.88, 554.37, 493.88, 440.0, 369.99, 329.63]
    : [329.63, 349.23, 440.0, 493.88, 523.25, 493.88, 392.0, 349.23];

  let gtrRootPhase = 0;
  let gtrFifthPhase = 0;
  let leadPhase1 = 0;
  let leadPhase2 = 0;
  let bassPhase = 0;
  let cabLp = 0;
  let cabLp2 = 0;
  const cabCutoff = Math.exp((-2 * Math.PI * 3600) / sampleRate);

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const beatIdx = Math.floor(t / beatSec);
    const beatPos = t - beatIdx * beatSec;
    const step16 = Math.floor(t / sixteenthSec);
    const step16Pos = t - step16 * sixteenthSec;
    const inIntro = i < introSamples;

    const rootHz = riffRoots[Math.floor(step16 / 2) % riffRoots.length];
    const fifthHz = rootHz * 1.4983; // Power chord 5th

    // 1. Rhythm Guitars (clean ambient arpeggio in intro -> tight palm-muted high-gain chugs)
    gtrRootPhase += (2 * Math.PI * rootHz) / sampleRate;
    gtrFifthPhase += (2 * Math.PI * fifthHz) / sampleRate;

    let rhythmGtr = 0;
    if (inIntro) {
      // Clean atmospheric shimmer chord during intro (tests safety caps on quiet-to-loud metal drops)
      const arpEnv = Math.exp(-beatPos * 3.2);
      rhythmGtr =
        0.18 *
        arpEnv *
        (Math.sin(gtrRootPhase * 2) +
          0.6 * Math.sin(gtrFifthPhase * 2) +
          0.35 * Math.sin(gtrRootPhase * 4.01));
    } else {
      // Syncopated palm-mute envelope on 16th/8th grid
      const isSyncGap = isDjent && (step16 % 7 === 3 || step16 % 11 === 5);
      const chugEnv = isSyncGap ? 0.04 : Math.exp(-step16Pos * 14.5) * 0.85 + 0.15;
      const rawPick =
        Math.sin(gtrRootPhase) +
        0.78 * Math.sin(gtrFifthPhase) +
        0.48 * Math.sin(2 * gtrRootPhase) +
        0.22 * (rand() * 2 - 1) * Math.exp(-step16Pos * 95);
      // Asymmetric tube saturation (distinct from flat digital clipping!)
      const preGain = rawPick * 3.4 * chugEnv;
      const saturated = Math.tanh(preGain + 0.12 * preGain * preGain);
      // 2-pole 4x12 guitar cabinet low-pass filter (~3.6 kHz)
      cabLp = cabCutoff * cabLp + (1 - cabCutoff) * saturated;
      cabLp2 = cabCutoff * cabLp2 + (1 - cabCutoff) * cabLp;
      rhythmGtr = cabLp2 * 0.34;
    }

    // 2. Harmonized Lead Guitar (twin-lead thirds in melodeath, soaring sustain elsewhere)
    const leadHz =
      leadNotes[beatIdx % leadNotes.length] *
      (1 + 0.009 * Math.sin(2 * Math.PI * 5.8 * t));
    const harmonyHz = leadHz * 1.1892; // Minor 3rd twin-lead harmony
    leadPhase1 += (2 * Math.PI * leadHz) / sampleRate;
    leadPhase2 += (2 * Math.PI * harmonyHz) / sampleRate;
    const leadWave1 = Math.tanh(
      2.6 *
        (Math.sin(leadPhase1) +
          0.5 * Math.sin(2 * leadPhase1) +
          0.25 * Math.sin(3 * leadPhase1))
    );
    const leadWave2 = isMelodeath
      ? 0.65 *
        Math.tanh(
          2.2 * (Math.sin(leadPhase2) + 0.45 * Math.sin(2 * leadPhase2))
        )
      : 0;
    const leadEnv = inIntro
      ? 0.25
      : 0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, beatPos / beatSec));
    const leadGtr = (leadWave1 + leadWave2) * (isMelodeath ? 0.14 : 0.12) * leadEnv;

    // 3. Metal Bass (deep sub fundamental + aggressive 950 Hz pick clank)
    let bass = 0;
    if (!inIntro) {
      bassPhase += (2 * Math.PI * rootHz) / sampleRate;
      const bassEnv = Math.exp(-step16Pos * 7.5) * 0.7 + 0.3;
      bass =
        (0.68 * Math.sin(bassPhase) +
          0.28 * Math.tanh(2.4 * Math.sin(2 * bassPhase)) +
          0.14 * Math.sin(6 * bassPhase)) *
        0.24 *
        bassEnv;
    }

    // 4. Metal Drums (Double-kick + Blast/Crack Snare + Dense China/Crash Cymbals)
    let drums = 0;
    if (!inIntro) {
      // Rapid double-kick pattern (every 16th in thrash/melodeath, syncopated in djent)
      const kickHit = isDjent
        ? step16 % 3 === 0 || step16 % 8 === 0
        : step16 % 2 === 0 || step16 % 4 === 1;
      if (kickHit && step16Pos < 0.095) {
        // Metal kick: 58 Hz sub + sharp 3.2 kHz beater click
        const kFreq = 58 + 165 * Math.exp(-step16Pos * 62);
        const sub = Math.exp(-step16Pos * 28) * Math.sin(2 * Math.PI * kFreq * step16Pos);
        const click =
          Math.exp(-step16Pos * 140) * Math.sin(2 * Math.PI * 3150 * step16Pos);
        drums += 0.38 * sub + 0.22 * click;
      }

      // Snare (blast beat on every 8th in melodeath, backbeat 1,3 in thrash/djent)
      const eighthPos = t % (beatSec / 2);
      const snareTrigger = isMelodeath ? eighthPos < 0.11 : beatIdx % 2 === 1 && beatPos < 0.13;
      const sTime = isMelodeath ? eighthPos : beatPos;
      if (snareTrigger) {
        const sEnv = Math.exp(-sTime * 29);
        const body = Math.sin(2 * Math.PI * 205 * sTime) * 0.24;
        const wires = (rand() * 2 - 1) * 0.38;
        drums += sEnv * (body + wires);
      }

      // Dense Crash / China Cymbal wash (critical HF transient test target!)
      const crashPos = t % (beatSec * 2);
      const crashDecay = Math.exp(-crashPos * 2.2) * 0.14;
      const hatPos = t % (beatSec / 2);
      const hatDecay = hatPos < 0.06 ? Math.exp(-hatPos * 65) * 0.16 : 0;
      const cymbalEnv = crashDecay + hatDecay;
      if (cymbalEnv > 0.004) {
        // Metallic inharmonic partials + bright noise above 5 kHz
        const noise = rand() * 2 - 1;
        const metallic =
          Math.sin(2 * Math.PI * 6420 * t) * 0.25 +
          Math.sin(2 * Math.PI * 9180 * t) * 0.25 +
          Math.sin(2 * Math.PI * 12650 * t) * 0.2;
        drums += cymbalEnv * (noise * 0.65 + metallic * 0.35);
      }
    }

    clean[i] = Math.max(-0.92, Math.min(0.92, rhythmGtr + leadGtr + bass + drums));
  }

  return clean;
}

/**
 * Generates a clean multi-stem studio reference track along with a synthetically degraded version
 * (codec shimmer, dispersive phase smear, narrowband resonance, clipping, DC bias, and band-limit).
 */
export function generateTrainingPair(spec: SyntheticTrackSpec): {
  clean: Float32Array;
  degraded: Float32Array;
  sampleRate: number;
} {
  const { sampleRate, degradation } = spec;
  const rand = createPrng(1337 + spec.id.length * 97);

  const clean =
    spec.genre === 'metal_instrumental'
      ? synthesizeMetalInstrumentalClean(spec, rand)
      : synthesizeGeneralClean(spec, rand);

  const n = clean.length;

  // Synthesize realistic codec + mastering flaws onto `degraded`
  const fftSize = 1024;
  const hopSize = 256;
  const stft = computeStft(clean, fftSize, hopSize);
  const { numFrames, numBins, real, imag } = stft;

  const resBin = (degradation.resonanceFreqHz * fftSize) / sampleRate;
  const limitBin = (degradation.bandLimitHz * fftSize) / sampleRate;
  const resLinear = Math.pow(10, degradation.resonanceGainDb / 20);

  for (let f = 0; f < numFrames; f++) {
    const base = f * numBins;
    for (let b = 1; b < numBins; b++) {
      const r = real[base + b];
      const im = imag[base + b];
      let mag = Math.hypot(r, im);
      let phase = Math.atan2(im, r);

      // Frequency-dependent dispersive phase smear (worse in mids/highs)
      const normFreq = b / numBins;
      const smearAngle =
        degradation.phaseSmearAmount *
        (1.8 * Math.sin(normFreq * 9.0) + 0.9 * Math.cos(f * 0.15 + normFreq * 14));
      phase += smearAngle;

      // Narrowband upper-mid resonance spike
      const distRes = (b - resBin) / 2.2;
      const resBoost = 1 + (resLinear - 1) * Math.exp(-0.5 * distRes * distRes);
      mag *= resBoost;

      // Codec metallic shimmer / musical noise in upper bands (1.8 kHz - bandLimit)
      const freqHz = (b * sampleRate) / fftSize;
      if (freqHz > 1800 && freqHz < degradation.bandLimitHz) {
        const chirpGate = Math.sin(f * 0.85 + b * 1.37) > 0.35 ? 1 : 0.2;
        const shimmerNoise =
          degradation.codecShimmerLevel * chirpGate * (0.25 + 0.75 * rand());
        mag += shimmerNoise * 1.4;
        if (chirpGate > 0.5) {
          phase += (rand() - 0.5) * 1.1 * degradation.codecShimmerLevel;
        }
      }

      // Steep codec band-limiting above bandLimitHz
      if (b > limitBin) {
        const rolloff = Math.exp(-((b - limitBin) / 8));
        mag *= rolloff;
      }

      real[base + b] = mag * Math.cos(phase);
      imag[base + b] = mag * Math.sin(phase);
    }
  }

  const spectralDegraded = computeIstft(stft);
  const degraded = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const rumble = degradation.rumbleLevel * Math.sin(2 * Math.PI * 18.5 * t);
    const driven =
      spectralDegraded[i] * degradation.clipDrive + rumble + degradation.dcOffset;
    degraded[i] = Math.max(-0.88, Math.min(0.88, driven));
  }

  return { clean, degraded, sampleRate };
}

/**
 * Generates a JSON training metadata manifest for offline ML/DSP training workflows.
 */
export function buildTrainingManifestJson(
  specs: SyntheticTrackSpec[]
): string {
  return JSON.stringify(
    {
      dataset: 'Chainsaw DSP Metal Instrumental & Mix Ground-Truth Pairs',
      generatedAt: new Date().toISOString(),
      pipelineOrder: [
        '1_declip_dc_sub',
        '2_stem_split_vocals_drums_bass_other',
        '3_phase_and_transient_repair',
        '4_adaptive_harmonic_percussive_masks',
        '5_dynamic_resonance_suppression',
        '6_bandwidth_extension_and_true_peak_limiter',
      ],
      pairs: specs.map((s) => ({
        id: s.id,
        title: s.title,
        genre: s.genre,
        bpm: s.bpm ?? 120,
        tuning: s.tuning ?? 'Standard',
        sampleRate: s.sampleRate,
        durationSec: s.durationSec,
        files: {
          cleanWav: `${s.id}-clean-24bit.wav`,
          degradedWav: `${s.id}-degraded-24bit.wav`,
        },
        degradationParams: s.degradation,
      })),
    },
    null,
    2
  );
}
