# Spotify AI DJ Mixing Cookbook & Reference

Reference material for the `spotify-dj` skill. Load this when authoring custom 7-channel curves, verifying Spotify Tuna value semantics, checking Camelot compatibility, or selecting native presets/FX.

---

## 1. Spotify Tuna Curve Value Semantics

All automation curves operate on normalized `position ∈ [0, 1]` (timeline across the overlap) and `value ∈ [0, 1]`.

| Channel | `value = 0.0` | `value = 0.5` | `value = 1.0` | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Volume (`volumeOut` / `volumeIn`)** | Mute (`-∞ dB`) | `-6 dB` | **Unity (`0 dB`)** | Hold `volumeOut = 1.0` until `swapAt - 0.02` for club punch. |
| **EQ (`low` / `mid` / `high`)** | **Kill (`-48 dB`)** | **Unity (`0 dB`, flat)** | Boost (`+6 dB`) | Vertical steps (`{x: s, y: 0.5}, {x: s, y: 0}`) are compiled automatically into Spotify's click-free `1/512` 4-point Bezier step (`s - 0.00195 → s`). |
| **Filter Cutoff (`filterOut` / `filterIn`)** | Low-Pass (`120 Hz`) | **Bypass / Neutral** | High-Pass (`9 kHz`) | `0..0.5` = LPF (`120 Hz → 16 kHz`); `0.5..1` = HPF (`20 Hz → 9 kHz`). To disable filtering cleanly, pass `filterFxStyle: "None"` (`id: 0`) instead of flat `0.5` curves. |
| **Tail FX (`echoDryWet` / `reverbDryWet` / `delayDryWet`)** | Dry (`0%`) | `50%` wet | `100%` wet | Always pair with matching `tailFxStyle` (`EchoHalfOutEnd`, `EchoHalfCutEnd`, `ReverbOutEnd`, `Delay3QCutEnd`). |

---

## 2. Proven Custom Curve Recipes

### Recipe A: Cliff-Edge Club Drop Swap (7-Channel, Zero-Hole, Echo Tail)
Best when Track A's full kick runs up to a cliff at `swapAt` (e.g., `0.5` on 4 bars, `0.667` on 6 bars, `0.8` on 10 bars) and Track B's kick drop hits right at `swapAt`.

```json
{
  "preset": "SimpleFade",
  "filterFxStyle": "None",
  "tailFxStyle": "EchoHalfOutEnd",
  "beatmatch": true,
  "customCurves": {
    "volumeOut": [
      { "position": 0, "value": 1 },
      { "position": 0.48, "value": 1 },
      { "position": 0.5, "value": 0.65, "smooth": true },
      { "position": 1, "value": 0 }
    ],
    "volumeIn": [
      { "position": 0, "value": 0.5, "smooth": true },
      { "position": 0.38, "value": 0.9, "smooth": true },
      { "position": 0.5, "value": 1 },
      { "position": 1, "value": 1 }
    ],
    "eqOut": {
      "low": [
        { "position": 0, "value": 0.5 },
        { "position": 0.5, "value": 0.5 },
        { "position": 0.5, "value": 0 },
        { "position": 1, "value": 0 }
      ],
      "mid": [
        { "position": 0, "value": 0.5 },
        { "position": 0.45, "value": 0.45, "smooth": true },
        { "position": 0.5, "value": 0.25, "smooth": true },
        { "position": 1, "value": 0 }
      ],
      "high": [
        { "position": 0, "value": 0.5 },
        { "position": 0.5, "value": 0.45, "smooth": true },
        { "position": 1, "value": 0.15 }
      ]
    },
    "eqIn": {
      "low": [
        { "position": 0, "value": 0 },
        { "position": 0.5, "value": 0 },
        { "position": 0.5, "value": 0.5 },
        { "position": 1, "value": 0.5 }
      ],
      "mid": [
        { "position": 0, "value": 0.38, "smooth": true },
        { "position": 0.48, "value": 0.5 },
        { "position": 1, "value": 0.5 }
      ],
      "high": [
        { "position": 0, "value": 0.44, "smooth": true },
        { "position": 0.48, "value": 0.5 },
        { "position": 1, "value": 0.5 }
      ]
    },
    "fxOut": {
      "echoDryWet": [
        { "position": 0, "value": 0 },
        { "position": 0.42, "value": 0 },
        { "position": 0.5, "value": 0.32 },
        { "position": 1, "value": 0.32 }
      ]
    }
  }
}
```

> Replace `0.5` (and its `0.48 / 0.45 / 0.42 / 0.38` offsets) with your exact `swapAt` (`0.667` for 4+2 bars, `0.8` for 8+2 bars). Omit `tailFxStyle` and `fxOut` when Track A already fades cleanly without needing an echo tail.

### Recipe B: Drumless Outro A → Full-Kick Entry B
Use when Track A has already dropped its drums (pure vocal/pad/synth tail) and Track B enters with full kick:
- `preset: "SimpleFade"`, `filterFxStyle: "None"`, `curveTemplate: "instant_low_takeover"`.
- Track B enters immediately with `eqIn.low = 0.5` (full bass intact) while Track A's lows stay killed at `0` and volume glides out smoothly.

### Recipe C: Wordplay / Cross-Genre / Key-Clash Clean Drop
Use when Camelot keys clash (`score < 0.55`) or jumping across genres/tempos:
- `preset: "SimpleFade"`, `filterFxStyle: "None"`, `curveTemplate: "clean_cut_echo"`, `swapAt: 0.5` (or exact shared-word downbeat).
- Optional high-energy festival riser: add `loopingStyle: "HalvingEnd"` (`1 → 0.5 → 0.25` beat roll on Track A leading into the cut).

### Recipe D: Deliberate High-Pass / Low-Pass Tension Build (When Desired)
If you intentionally want a tension sweep on Track B *before* a cliff drop:
- Keep the sweep strictly inside `[0, swapAt]` and return `cutoff` to **`0.5` (exact bypass)** at `swapAt` so Track B hits full-spectrum clarity on the drop!
- Example `filterIn.cutoff`: `[{ position: 0, value: 0.72 }, { position: 0.48, value: 0.5, smooth: true }, { position: 1, value: 0.5 }]` paired with `filterFxStyle: "FilterIn"`.

---

## 3. Camelot Harmonic Wheel Quick Reference

| Relation | Example (from `7A`) | Score | Mixing Guidance |
| :--- | :--- | :---: | :--- |
| **Exact Match** | `7A → 7A` | `1.00` | Long 8–16 bar harmonic blends & overlapping synth/vocal layers. |
| **±1 Fifth / Fourth** | `7A → 8A` (lift) / `6A` (smooth) | `0.94` | Seamless 6–10 bar club blends; `+1` builds energy, `-1` deepens mood. |
| **Relative Major/Minor** | `7A ↔ 7B` | `0.90` | Emotional bright/dark shift; great for 4–8 bar cliff drops. |
| **Diagonal Shift** | `7A → 8B` / `6B` | `0.78` | Works well for 4–6 bar blends if mids don't fight. |
| **+2 / +7 Energy Boost** | `7A → 9A` / `2A` | `0.72` | Classic club key-lift; keep harmonic overlap short (2–4 bars) or swap on drums. |
| **Clash (`dist >= 3`)** | `7A → 1A` / `12A → 7B` | `0.25` | Avoid overlapping melodies! Use drum-only break, `clean_cut_echo`, or `HalvingEnd` cut. |

---

## 4. Native Spotify Style Catalog Quick Lookup

- **Presets (`preset`)**: `SimpleFade` (clean base for custom curves), `BassSwap`, `BassSwapAtEnd`, `EqSwap`, `BassAndMidSwap`, `BassSwapFilterIn`, `BassSwapFilterOut`, `BassSwapEcho`, `FilterFadeIn`, `FilterFadeOut`, `FilterFadeInOut`, `LowPassFilterFadeInOut`, `SimpleCut`, `EchoCut`, `ReverbCut`, `RiserCut`, `ReverbRiserCut`, `Dissolve`, `Surge`, `Afterglow`.
- **Filter FX (`filterFxStyle`)**: `None`, `FilterIn`, `FilterOut`, `FilterInFilterOut`, `LowPassFilterIn`, `LowPassFilterOut`, `LowPassFilterInLowPassFilterOut`, `FilterInLowPassFilterOut`, `LowPassFilterInFilterOut`, `HighPassFilterHalfOut`, `Echo`, `Reverb`, `Riser`, `ReverbRiser`, `NoiseOutEnd`.
- **Tail FX (`tailFxStyle`)**: `None`, `ReverbOutCentre`, `ReverbCutEnd`, `ReverbOutEnd`, `EchoHalfCutEnd`, `EchoHalfOutEnd`, `Echo3QCutEnd`, `Echo3QOutEnd`, `DelayHalfCutEnd`, `Delay3QCutEnd`, `Echo1CutEnd`, `Echo1OutEnd`.
- **Looping (`loopingStyle`)**: `None`, `OneBeat`, `TwoBeat`, `FourBeat`, `EightBeat`, `SixteenBeat`, `HalvingEnd`.
- **CDJ Jogwheel FX (`jogwheelStyle`)**: `None`, `Spinback1Beat`, `Spinback2Beat` (alias `spinback`/`backspin`), `Spinback4Beat`, `VinylStop1BeatEarly`, `VinylStop1BeatMid`, `VinylStop1BeatEnd` (alias `vinyl_brake`), `VinylStop4Beat` (alias `slow_brake`).
- **Live Vocal Stem (`dj_audio_console`)**: `singAlongEnabled: true/false`, `vocalVolume: 0.0..1.0` (`0.1` deep vocal cut, `0.25` reduced, `1.0` full vocal).
- **Zero-Hole Curve Templates (`curveTemplate`)**: `hard_drum_swap`, `hard_drum_swap_end`, `instant_low_takeover`, `clean_cut_echo`.

---

## 5. Desktop Playback Constraints Checklist

1. **`startBMs >= 500ms`** (prefer `>= 1500ms`, Bar 2–4) when beatmatching (`speedB != 1`) to avoid Spotify Desktop's C++ pre-roll race dropping Track A.
2. **`durationMs <= 35000ms`**: Spotify's hard maximum overlap window (`maxTransitionLengthMs = 35000`).
3. **`speedB ∈ [0.97, 1.03]`** ideal (`[0.95, 1.05]` max before pitch artifacts become noticeable).
4. **Global Playback Console**: Always turn `automix: false` and `crossfade: false` before playing Mixed Playlists; keep `shuffle: false` on the playlist context.
5. **Local Tempo Drift**: Always rely on `durationBars` (measured from real local downbeats by `spicetify-mcp`) rather than hand-calculating `durationMs` from global average BPM.
