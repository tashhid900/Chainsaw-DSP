# Chainsaw DSP
![Image Alt](https://github.com/tashhid900/Chainsaw-DSP/blob/33913950f27f0b3e89220445f4d3553b314b0c72/Chainsaw%20DSP.png)
### Cut the artifacts. Keep the aggression.

Chainsaw DSP is a modular audio-restoration and spectral-effects workstation built for high-gain guitars, fast double-kick drums, and dense mixes.

Rather than processing everything through a single end-to-end neural network, Chainsaw DSP uses a fixed-order, six-stage restoration pipeline. Initial cleanup prepares the signal for stem separation, then targeted processing addresses phase smear, softened transients, metallic shimmer, watery tails, and harsh resonances.

A dedicated **Spectral Disruptor** adds controlled spectral destruction for creative sound design or restoration stress testing.

## Restoration Pipeline

Processing order matters: nonlinear stages can make earlier defects harder to remove. Chainsaw DSP keeps cleanup and targeted repair ahead of bandwidth extension and final limiting.

| Stage | Processor | Purpose |
| --- | --- | --- |
| 1 | **De-clip & DC/Sub Cleanup** | Repair hard-clipped peaks, remove DC offset, and reduce low-frequency rumble before downstream analysis. |
| 2 | **Stem Separation** | Separate vocals, drums, bass, and other instruments for source-specific treatment. |
| 3 | **Phase & Transient Repair** | Reduce frequency-dependent timing smear and restore attack, with particular attention to kick and snare definition. |
| 4 | **Adaptive Artifact Masking** | Apply separate harmonic and percussive spectral masks to reduce metallic shimmer and watery tails while protecting cymbal detail. |
| 5 | **Dynamic Resonance Suppression** | Control narrowband spikes, upper-mid fizz, and harsh highs without applying a blanket static EQ cut. |
| 6 | **Bandwidth Extension & Limiting** | Reconstruct rolled-off high-frequency detail, then manage output peaks with gentle true-peak limiting. |

## Metal Instrumental Profile

Chainsaw DSP starts with **Metal Instrumental** selected and a **thrash-riff and double-kick reference pair** loaded.

The profile configures all six stages for distorted guitars and dense percussion:

- **34 Hz chug-safe sub filter**
- Hard-clipped peak repair
- Strong kick and snare transient restoration
- Cymbal-safe artifact masking
- Dynamic upper-mid fizz suppression
- **−7.5 dB attenuation cap** to constrain aggressive reduction

Switch between **Metal Instrumental** and **Standard Mix** in the pipeline sidebar.

Use **Load Audio** to import your own track without changing the active Metal calibration.

## Spectral Disruptor

The **Spectral Disruptor** tab provides an STFT-based effects processor. A quick **Disruptor: ON/OFF** toggle is also available in **Pipeline Studio**.

### Controls

| Control | Function |
| --- | --- |
| **Dry/Wet Mix** | Blend the unprocessed and disrupted signals. |
| **Dispersive Phase Scatter** | Introduce frequency-dependent phase disruption. |
| **Sweeping Spectral Comb** | Apply a moving comb-shaped spectral pattern. |
| **Harmonic Bin Shear** | Skew spectral-bin relationships for harmonic distortion and movement. |
| **Spectral Freeze/Stutter** | Hold and repeat spectral frames. |
| **Chirp Injection** | Add chirp-like artifacts for sound design or stress testing. |

### Routing Modes

**Post-Pipeline — FX**

Apply disruption after restoration for creative processing. Presets include:

- **Metal Djent Glitch**
- **Phase Vortex**

Post-pipeline effects remain under true-peak ceiling protection.

**Pre-Pipeline — Stress**

Inject artifacts before Stage 1 to evaluate the restoration chain. Use **Codec Annihilator** to stress all six stages and compare what they remove, preserve, or leave behind.

## Monitoring & Safeguards

- **Loudness-matched A/B bypass:** Compare dry and processed audio at equal LUFS so louder does not automatically sound better.
- **Artifact-only delta monitoring:** Audition the difference signal to identify unwanted removal and over-processing.
- **Overlap-add chunk processing:** Reduce boundary clicks and discontinuities when processing full-length tracks.
- **Consistent phase handling:** Help maintain stereo stability across processing chunks.
- **Per-band safety caps:** Constrain energy removal and synthesis to protect sparse passages, exposed instruments, and solo vocals.

## Usage

1. Open **Pipeline Studio** and audition the default reference pair.
2. Select **Metal Instrumental** or **Standard Mix**.
3. Choose **Load Audio** to work with your own material.
4. Adjust the restoration stages while checking loudness-matched bypass and delta monitoring.
5. Enable **Spectral Disruptor** for post-pipeline effects or pre-pipeline stress testing.
6. Recheck cymbal decay, guitar sustain, kick definition, and stereo stability after processing.

## Design Philosophy

- **Target individual defects** rather than reconstructing the entire mix unnecessarily.
- **Preserve musical detail** instead of maximizing artifact removal at any cost.
- **Keep processing modular and predictable** with a fixed restoration order.
- **Make over-processing audible** through matched comparisons and delta monitoring.

## Limitations

Restoration cannot guarantee recovery of the original recording. Severe clipping, codec damage, and phase distortion may remain audible, and separation can introduce artifacts of its own.

Bandwidth extension estimates missing high-frequency content; it does not recover an exact, unavailable original.
