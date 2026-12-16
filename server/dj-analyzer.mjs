// Local DSP feature analyzer, Camelot harmonic engine, Wordplay helper,
// and Spotify PlaylistMixing style catalog for Spicetify MCP v2 AI DJ.

// =========================================================
// 1. Spotify PlaylistMixing (Tuna) Verified Style Catalog
// =========================================================

export const DJ_PRESETS = Object.freeze({
  None: 0,
  SimpleFade: 1,
  EqSwap: 2,
  BassSwap: 3,
  BassSwapFilterIn: 4,
  BassSwapFilterOut: 5,
  BassSwapEcho: 6,
  BassAndMidSwap: 7,
  FilterFadeOut: 8,
  FilterFadeIn: 9,
  FilterFadeInOut: 10,
  SimpleCut: 11,
  ReverbCut: 12,
  RiserCut: 13,
  ReverbRiserCut: 14,
  EchoCut: 15,
  BassSwapAtEnd: 16,
  BassSwapLowPassFilterIn: 17,
  BassSwapLowPassFilterOut: 18,
  LowPassFilterFadeInOut: 19,
  Dissolve: 20,
  Surge: 21,
  Afterglow: 22,
});

export const DJ_VOLUME_STYLES = Object.freeze({
  None: 0,
  Cut: 1,
  Crossfade: 2,
  SlowInFastOut: 3,
  FastInSlowOut: 4,
  SlowInSlowOut: 5,
  CrossShape: 6,
  FullOverlap: 7,
  Switcheroo: 8,
  SlowInFastOutAtEnd: 9,
  FastInAtStartSlowOut: 10,
  SlowInSemiFastOutAtEnd: 11,
});

export const DJ_EQ_STYLES = Object.freeze({
  None: 0,
  EqSwap: 1,
  BassFadeIn: 2,
  BassCrossfade: 3,
  BassSwap: 4,
  BassAndMidSwap: 7,
  MidSwap: 8,
  HiSwap: 9,
  BassSwapAtEnd: 10,
  BassSwapAtStart: 11,
  BassCuts: 12,
  NoBass: 13,
  StartFadeOut: 14,
  BassFadeOut: 15,
});

export const DJ_FILTER_FX_STYLES = Object.freeze({
  None: 0,
  Echo: 1,
  Reverb: 2,
  Riser: 3,
  ReverbRiser: 4,
  FilterIn: 5,
  FilterOut: 6,
  FilterInFilterOut: 7,
  EchoAtEnd: 8,
  LowPassFilterIn: 9,
  LowPassFilterOut: 10,
  LowPassFilterInLowPassFilterOut: 11,
  FilterInLowPassFilterOut: 12,
  LowPassFilterInFilterOut: 13,
  HighPassFilterHalfOut: 14,
  NoiseOutEnd: 15,
});

export const DJ_TAIL_FX_STYLES = Object.freeze({
  None: 0,
  ReverbOutCentre: 1,
  ReverbCutEnd: 2,
  ReverbOutEnd: 3,
  EchoHalfCutEnd: 4,
  EchoHalfOutEnd: 5,
  Echo3QCutEnd: 6,
  Echo3QOutEnd: 7,
  DelayHalfCutEnd: 8,
  Delay3QCutEnd: 9,
  Echo1CutEnd: 10,
  Echo1OutEnd: 11,
});

export const DJ_LOOPING_STYLES = Object.freeze({
  None: 0,
  OneBeat: 8,
  TwoBeat: 1,
  FourBeat: 2,
  EightBeat: 3,
  SixteenBeat: 4,
  HalvingEnd: 5,
});

export const DJ_JOGWHEEL_STYLES = Object.freeze({
  None: 0,
  Spinback1Beat: 1,
  Spinback2Beat: 2,
  Spinback4Beat: 3,
  VinylStop1BeatEarly: 4,
  VinylStop1BeatMid: 5,
  VinylStop1BeatEnd: 6,
  VinylStop4Beat: 7,
});

export const BEATMATCH_PREFERENCE = Object.freeze({
  auto: 0,
  off: 1,
  on: 2,
});

const STYLE_ALIASES = Object.freeze({
  // Volume friendly aliases
  smoothcrossfade: 'CrossShape',
  overlap: 'FullOverlap',
  centercut: 'Cut',
  fadeinfadeout: 'SlowInSlowOut',
  fadeinfastout: 'SlowInFastOut',
  cutinfadeout: 'FastInAtStartSlowOut',
  fadeincutout: 'SlowInFastOutAtEnd',
  // EQ friendly aliases
  centerbassswap: 'BassSwap',
  endbassswap: 'BassSwapAtEnd',
  startbassswap: 'BassSwapAtStart',
  quickbasscut: 'BassCuts',
  longbasscut: 'NoBass',
  threebandfade: 'EqSwap',
  // Filter FX friendly aliases
  hpfi: 'FilterIn',
  hpfo: 'FilterOut',
  hpfihpfo: 'FilterInFilterOut',
  hpfilpfo: 'FilterInLowPassFilterOut',
  lpfi: 'LowPassFilterIn',
  lpfo: 'LowPassFilterOut',
  lpfilpfo: 'LowPassFilterInLowPassFilterOut',
  lpfihpfo: 'LowPassFilterInFilterOut',
  // Jogwheel / CDJ friendly aliases
  spinback: 'Spinback2Beat',
  backspin: 'Spinback2Beat',
  backspin1: 'Spinback1Beat',
  backspin2: 'Spinback2Beat',
  backspin4: 'Spinback4Beat',
  vinylstop: 'VinylStop1BeatEnd',
  vinylbrake: 'VinylStop1BeatEnd',
  brake: 'VinylStop1BeatEnd',
  slowbrake: 'VinylStop4Beat',
  vinylbrake4: 'VinylStop4Beat',
});

function normalizeKey(str) {
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function resolveStyleId(table, value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number' && Number.isInteger(value)) {
    const validIds = Object.values(table);
    if (!validIds.includes(value)) {
      throw new Error(`Unknown style ID ${value}. Valid names: ${Object.keys(table).join(', ')}`);
    }
    return value;
  }
  const norm = normalizeKey(value);
  const aliased = STYLE_ALIASES[norm] ? normalizeKey(STYLE_ALIASES[norm]) : norm;
  for (const [name, id] of Object.entries(table)) {
    const n = normalizeKey(name);
    if (n === norm || n === aliased) return id;
  }
  throw new Error(`Unknown style "${value}". Valid options: ${Object.keys(table).join(', ')}`);
}

export function styleIdToName(table, id) {
  if (id === undefined || id === null) return null;
  for (const [name, val] of Object.entries(table)) {
    if (val === id) return name;
  }
  return String(id);
}

export function getDjStyleCatalog() {
  return {
    presets: Object.keys(DJ_PRESETS),
    volumeStyles: Object.keys(DJ_VOLUME_STYLES),
    eqStyles: Object.keys(DJ_EQ_STYLES),
    filterFxStyles: Object.keys(DJ_FILTER_FX_STYLES),
    tailFxStyles: Object.keys(DJ_TAIL_FX_STYLES),
    loopingStyles: Object.keys(DJ_LOOPING_STYLES),
    jogwheelStyles: Object.keys(DJ_JOGWHEEL_STYLES),
    curveTemplates: ['hard_drum_swap', 'hard_drum_swap_end', 'instant_low_takeover', 'clean_cut_echo'],
  };
}

// =========================================================
// 1b. Spotify Automation Curve Builder & Zero-Hole Templates
// =========================================================

export function buildSpotifyCurveProto(waypoints) {
  if (!Array.isArray(waypoints) || waypoints.length < 2) return undefined;
  const STEP_WIDTH = 1 / 512; // Matches Spotify native BassSwap (0.498046875 -> 0.5) click-free step
  const pts = [...waypoints]
    .map((p) => ({
      position: Math.max(0, Math.min(1, Number(p.position ?? p.x ?? 0))),
      value: Math.max(0, Math.min(1, Number(p.value ?? p.y ?? 0))),
      smooth: Boolean(p.smooth),
    }))
    .sort((a, b) => a.position - b.position);

  const curves = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (b.position <= a.position) {
      if (a.value !== b.value) {
        const prev = curves.length > 0 ? curves[curves.length - 1] : null;
        if (prev && prev.end >= a.position && prev.end - prev.start > STEP_WIDTH * 1.1) {
          const stepStart = Math.max(prev.start + 1e-4, a.position - STEP_WIDTH);
          prev.end = stepStart;
          curves.push({
            points: [
              { x: 0, y: a.value },
              { x: 0.5, y: a.value },
              { x: 0.5, y: b.value },
              { x: 1, y: b.value },
            ],
            start: stepStart,
            end: a.position,
          });
        } else {
          const nextPos = pts[i + 2]?.position ?? 1;
          const stepEnd = Math.min(nextPos > a.position ? nextPos : 1, a.position + STEP_WIDTH);
          if (stepEnd > a.position) {
            curves.push({
              points: [
                { x: 0, y: a.value },
                { x: 0.5, y: a.value },
                { x: 0.5, y: b.value },
                { x: 1, y: b.value },
              ],
              start: a.position,
              end: stepEnd,
            });
            b.position = stepEnd;
          } else {
            curves.push({
              points: [
                { x: 0, y: a.value },
                { x: 1, y: b.value },
              ],
              start: a.position,
              end: a.position,
            });
          }
        }
      }
      continue;
    }
    if (a.smooth) {
      curves.push({
        points: [
          { x: 0, y: a.value },
          { x: 1 / 3, y: a.value },
          { x: 2 / 3, y: b.value },
          { x: 1, y: b.value },
        ],
        start: a.position,
        end: b.position,
      });
    } else {
      curves.push({
        points: [
          { x: 0, y: a.value },
          { x: 1, y: b.value },
        ],
        start: a.position,
        end: b.position,
      });
    }
  }
  return { curves, minimum: 0, maximum: 1 };
}

export function evaluateSpotifyCurve(curveObj, x) {
  if (!curveObj?.curves?.length) return null;
  const tClamped = Math.max(0, Math.min(1, x));
  let seg = curveObj.curves[0];
  for (const c of curveObj.curves) {
    if (tClamped >= c.start && tClamped <= c.end) {
      seg = c;
      if (c.end > c.start) break;
    } else if (tClamped > c.end) {
      seg = c;
    }
  }
  const pts = seg.points || [];
  if (pts.length === 0) return null;
  if (pts.length === 1 || seg.end <= seg.start) return pts[pts.length - 1].y;
  const u = Math.max(0, Math.min(1, (tClamped - seg.start) / (seg.end - seg.start)));
  if (pts.length === 4) {
    const inv = 1 - u;
    return (
      inv * inv * inv * pts[0].y +
      3 * inv * inv * u * pts[1].y +
      3 * inv * u * u * pts[2].y +
      u * u * u * pts[3].y
    );
  }
  return pts[0].y + (pts[pts.length - 1].y - pts[0].y) * u;
}

export function buildCurveTemplateOverrides(templateName, { swapAt = 0.5, eqUnity = 0.5 } = {}) {
  if (!templateName) return null;
  const s = Math.max(0.05, Math.min(0.98, Number(swapAt) || 0.5));
  const u = Math.max(0.25, Math.min(1, Number(eqUnity) || 0.5));
  const flatNeutral = () =>
    buildSpotifyCurveProto([
      { position: 0, value: 0.5 },
      { position: 1, value: 0.5 },
    ]);

  switch (templateName) {
    case 'hard_drum_swap':
      // Zero-hole club drum switch: Track A stays 100% loud until swapAt; click-free EQ-low step swap, filter explicitly None!
      return {
        filterFxStyleOverride: { id: DJ_FILTER_FX_STYLES.None },
        volumeOutCurveOverride: buildSpotifyCurveProto([
          { position: 0, value: 1 },
          { position: s, value: 1, smooth: true },
          { position: 1, value: 0 },
        ]),
        volumeInCurveOverride: buildSpotifyCurveProto([
          { position: 0, value: 0.85, smooth: true },
          { position: s, value: 1 },
          { position: 1, value: 1 },
        ]),
        eqOutCurveOverrides: {
          low: buildSpotifyCurveProto([
            { position: 0, value: u },
            { position: s, value: u },
            { position: s, value: 0 },
            { position: 1, value: 0 },
          ]),
          mid: flatNeutral(),
          high: flatNeutral(),
        },
        eqInCurveOverrides: {
          low: buildSpotifyCurveProto([
            { position: 0, value: 0 },
            { position: s, value: 0 },
            { position: s, value: u },
            { position: 1, value: u },
          ]),
          mid: flatNeutral(),
          high: flatNeutral(),
        },
      };

    case 'hard_drum_swap_end':
      // Full-energy overlap until final beat drop (x=0.96), then instant low-end handoff, filter explicitly None!
      return {
        filterFxStyleOverride: { id: DJ_FILTER_FX_STYLES.None },
        volumeOutCurveOverride: buildSpotifyCurveProto([
          { position: 0, value: 1 },
          { position: 0.96, value: 1 },
          { position: 1, value: 0 },
        ]),
        volumeInCurveOverride: buildSpotifyCurveProto([
          { position: 0, value: 0.9 },
          { position: 0.96, value: 1 },
          { position: 1, value: 1 },
        ]),
        eqOutCurveOverrides: {
          low: buildSpotifyCurveProto([
            { position: 0, value: u },
            { position: 0.98, value: u },
            { position: 0.98, value: 0 },
            { position: 1, value: 0 },
          ]),
          mid: flatNeutral(),
          high: flatNeutral(),
        },
        eqInCurveOverrides: {
          low: buildSpotifyCurveProto([
            { position: 0, value: 0 },
            { position: 0.98, value: 0 },
            { position: 0.98, value: u },
            { position: 1, value: u },
          ]),
          mid: flatNeutral(),
          high: flatNeutral(),
        },
      };

    case 'instant_low_takeover':
      // Track A has no drums (outro/breakdown) -> DO NOT strip Track B's kick/bass at all!
      return {
        filterFxStyleOverride: { id: DJ_FILTER_FX_STYLES.None },
        volumeOutCurveOverride: buildSpotifyCurveProto([
          { position: 0, value: 1 },
          { position: 0.65, value: 0.85, smooth: true },
          { position: 1, value: 0 },
        ]),
        volumeInCurveOverride: buildSpotifyCurveProto([
          { position: 0, value: 0.95 },
          { position: 0.15, value: 1 },
          { position: 1, value: 1 },
        ]),
        eqOutCurveOverrides: {
          low: buildSpotifyCurveProto([
            { position: 0, value: 0 },
            { position: 1, value: 0 },
          ]),
          mid: flatNeutral(),
          high: flatNeutral(),
        },
        eqInCurveOverrides: {
          low: buildSpotifyCurveProto([
            { position: 0, value: u },
            { position: 1, value: u },
          ]),
          mid: flatNeutral(),
          high: flatNeutral(),
        },
      };

    case 'clean_cut_echo':
      // Cross-genre / wall-of-sound switch: echo tail on A + instant clean drop into B at swapAt
      return {
        filterFxStyleOverride: { id: DJ_FILTER_FX_STYLES.None },
        fxStyleOverride: { id: DJ_TAIL_FX_STYLES.EchoHalfCutEnd },
        volumeOutCurveOverride: buildSpotifyCurveProto([
          { position: 0, value: 1 },
          { position: s, value: 1 },
          { position: s, value: 0 },
          { position: 1, value: 0 },
        ]),
        volumeInCurveOverride: buildSpotifyCurveProto([
          { position: 0, value: 0 },
          { position: s, value: 0 },
          { position: s, value: 1 },
          { position: 1, value: 1 },
        ]),
        eqOutCurveOverrides: { low: flatNeutral(), mid: flatNeutral(), high: flatNeutral() },
        eqInCurveOverrides: { low: flatNeutral(), mid: flatNeutral(), high: flatNeutral() },
        fxOutCurveOverrides: {
          echoDryWet: buildSpotifyCurveProto([
            { position: 0, value: 0 },
            { position: Math.max(0, s - 0.18), value: 0 },
            { position: s, value: 0.72 },
            { position: 1, value: 0.72 },
          ]),
        },
      };

    default:
      throw new Error(
        `Unknown curveTemplate "${templateName}". Valid options: hard_drum_swap, hard_drum_swap_end, instant_low_takeover, clean_cut_echo`
      );
  }
}

export function compileCustomCurves(customCurves) {
  if (!customCurves || typeof customCurves !== 'object') return null;
  const out = {};
  if (customCurves.volumeOut) out.volumeOutCurveOverride = buildSpotifyCurveProto(customCurves.volumeOut);
  if (customCurves.volumeIn) out.volumeInCurveOverride = buildSpotifyCurveProto(customCurves.volumeIn);

  const compileGroup = (group, keys) => {
    if (!group || typeof group !== 'object') return undefined;
    const g = {};
    for (const k of keys) {
      if (group[k]) g[k] = buildSpotifyCurveProto(group[k]);
    }
    return Object.keys(g).length ? g : undefined;
  };

  const eqOut = compileGroup(customCurves.eqOut, ['low', 'mid', 'high']);
  const eqIn = compileGroup(customCurves.eqIn, ['low', 'mid', 'high']);
  const fltOut = compileGroup(customCurves.filterOut, ['cutoff', 'resonance', 'noiseColor']);
  const fltIn = compileGroup(customCurves.filterIn, ['cutoff', 'resonance', 'noiseColor']);
  const fxOut = compileGroup(customCurves.fxOut, ['echoDryWet', 'reverbDryWet', 'delayDryWet']);
  const fxIn = compileGroup(customCurves.fxIn, ['echoDryWet', 'reverbDryWet', 'delayDryWet']);

  if (eqOut) out.eqOutCurveOverrides = eqOut;
  if (eqIn) out.eqInCurveOverrides = eqIn;
  if (fltOut) out.filterOutCurveOverrides = fltOut;
  if (fltIn) out.filterInCurveOverrides = fltIn;
  if (fxOut) out.fxOutCurveOverrides = fxOut;
  if (fxIn) out.fxInCurveOverrides = fxIn;

  return Object.keys(out).length ? out : null;
}

// =========================================================
// 2. Camelot Wheel & Harmonic / BPM Compatibility
// =========================================================

// Pitch class 0=C, 1=C#, 2=D, ..., 11=B. mode 1=Major(B), 0=Minor(A).
const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MAJOR_TO_CAMELOT = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const MINOR_TO_CAMELOT = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];

export function pitchClassModeToCamelot(keyInt, modeInt) {
  if (!Number.isInteger(keyInt) || keyInt < 0 || keyInt > 11) return null;
  if (modeInt === 1) return MAJOR_TO_CAMELOT[keyInt];
  if (modeInt === 0) return MINOR_TO_CAMELOT[keyInt];
  return null;
}

export function pitchClassModeToKeyName(keyInt, modeInt) {
  if (!Number.isInteger(keyInt) || keyInt < 0 || keyInt > 11) return null;
  const root = PITCH_NAMES[keyInt];
  if (modeInt === 1) return `${root} Major`;
  if (modeInt === 0) return `${root} Minor`;
  return root;
}

export function parseCamelot(camelot) {
  if (!camelot || typeof camelot !== 'string') return null;
  const m = camelot.trim().toUpperCase().match(/^(1[0-2]|[1-9])([AB])$/);
  if (!m) return null;
  return { num: Number(m[1]), letter: m[2], code: `${m[1]}${m[2]}` };
}

function wrapCamelot(n) {
  return ((n - 1 + 12) % 12) + 1;
}

export function getCompatibleCamelotKeys(camelot) {
  const parsed = parseCamelot(camelot);
  if (!parsed) return [];
  const { num, letter } = parsed;
  const other = letter === 'A' ? 'B' : 'A';
  return [
    `${num}${letter}`, // exact
    `${wrapCamelot(num + 1)}${letter}`, // +1 fifth up
    `${wrapCamelot(num - 1)}${letter}`, // -1 fourth up
    `${num}${other}`, // relative major/minor
    `${wrapCamelot(num + 2)}${letter}`, // +2 energy boost (+2 semitones)
  ];
}

export function computeHarmonicCompatibility(camelotA, camelotB) {
  const a = parseCamelot(camelotA);
  const b = parseCamelot(camelotB);
  if (!a || !b) {
    return { score: null, relation: 'unknown', camelotA: camelotA || null, camelotB: camelotB || null };
  }
  const dist = Math.min((b.num - a.num + 12) % 12, (a.num - b.num + 12) % 12);
  const dirStep = (b.num - a.num + 12) % 12;

  if (a.code === b.code) {
    return { score: 1.0, relation: 'exact_match', camelotA: a.code, camelotB: b.code };
  }
  if (a.letter === b.letter && dist === 1) {
    return { score: 0.94, relation: dirStep === 1 ? 'fifth_up_lift' : 'fourth_up_smooth', camelotA: a.code, camelotB: b.code };
  }
  if (a.num === b.num && a.letter !== b.letter) {
    return { score: 0.9, relation: 'relative_major_minor', camelotA: a.code, camelotB: b.code };
  }
  if (a.letter !== b.letter && dist === 1) {
    return { score: 0.78, relation: 'diagonal_mood_shift', camelotA: a.code, camelotB: b.code };
  }
  if (a.letter === b.letter && (dirStep === 2 || dirStep === 7)) {
    return { score: 0.72, relation: dirStep === 7 ? 'semitone_energy_boost' : 'whole_tone_energy_boost', camelotA: a.code, camelotB: b.code };
  }
  if (dist === 2) {
    return { score: 0.55, relation: 'moderate_tension', camelotA: a.code, camelotB: b.code };
  }
  return { score: 0.25, relation: 'harmonic_clash_prefer_cut_or_drum_break', camelotA: a.code, camelotB: b.code };
}

export function computeBpmCompatibility(bpmA, bpmB) {
  if (!Number.isFinite(bpmA) || !Number.isFinite(bpmB) || bpmA <= 0 || bpmB <= 0) {
    return { bpmA: bpmA ?? null, bpmB: bpmB ?? null, compatible: null, mode: 'unknown' };
  }
  const candidates = [
    { mode: 'direct', effectiveB: bpmB },
    { mode: 'double_time_B', effectiveB: bpmB * 2 },
    { mode: 'half_time_B', effectiveB: bpmB / 2 },
  ];
  let best = candidates[0];
  let bestPct = Infinity;
  for (const c of candidates) {
    const pct = Math.abs(c.effectiveB - bpmA) / bpmA;
    if (pct < bestPct) {
      bestPct = pct;
      best = c;
    }
  }
  const ratio = Number((bpmA / best.effectiveB).toFixed(4));
  const percentDiff = Number((bestPct * 100).toFixed(2));
  let rating = 'hard_jump';
  if (percentDiff <= 3) rating = 'locked';
  else if (percentDiff <= 8) rating = 'natural_beatmatch';
  else if (percentDiff <= 15) rating = 'stretchable_beatmatch';

  return {
    bpmA: Number(bpmA.toFixed(2)),
    bpmB: Number(bpmB.toFixed(2)),
    deltaBpm: Number((best.effectiveB - bpmA).toFixed(2)),
    percentDiff,
    recommendedSpeedB: ratio,
    mode: best.mode,
    rating,
    compatible: percentDiff <= 10,
  };
}

// =========================================================
// 3. Time, Beat Grid & Waveform Math Utilities
// =========================================================

export function formatMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0:00.0';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec - mins * 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs.toFixed(1)}`;
}

export function extractBeatGrid(raw) {
  const metaBeats = raw?.beats?.beats;
  const beatsPerBar = raw?.beats?.beatsPerBar || raw?.audioData?.track?.time_signature || 4;

  if (Array.isArray(metaBeats) && metaBeats.length > 0) {
    const beatsMs = [];
    const downbeatsMs = [];
    for (const b of metaBeats) {
      const ms = Math.round((b.time ?? 0) * 1000);
      beatsMs.push(ms);
      if (b.value === 1 || (b.downbeatConfidence ?? 0) >= 0.5) {
        downbeatsMs.push(ms);
      }
    }
    return { beatsMs, downbeatsMs, beatsPerBar, source: 'spotify_beats' };
  }

  const analysisBeats = raw?.audioData?.beats || [];
  const analysisBars = raw?.audioData?.bars || [];
  const beatsMs = analysisBeats.map((b) => Math.round((b.start ?? 0) * 1000));
  const downbeatsMs = analysisBars.map((b) => Math.round((b.start ?? 0) * 1000));
  return { beatsMs, downbeatsMs, beatsPerBar, source: 'audio_analysis' };
}

export function snapMsToBeatGrid(targetMs, beatGrid, { preferDownbeat = false, maxSnapMs = 450 } = {}) {
  const grid = preferDownbeat && beatGrid?.downbeatsMs?.length ? beatGrid.downbeatsMs : beatGrid?.beatsMs;
  if (!Array.isArray(grid) || grid.length === 0 || !Number.isFinite(targetMs)) {
    return { snappedMs: Math.max(0, Math.round(targetMs || 0)), snapped: false, deltaMs: 0 };
  }
  let lo = 0;
  let hi = grid.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] < targetMs) lo = mid + 1;
    else hi = mid;
  }
  let best = grid[lo];
  if (lo > 0 && Math.abs(grid[lo - 1] - targetMs) < Math.abs(best - targetMs)) {
    best = grid[lo - 1];
  }
  const delta = best - targetMs;
  if (Math.abs(delta) <= maxSnapMs) {
    return { snappedMs: best, snapped: true, deltaMs: Math.round(delta) };
  }
  return { snappedMs: Math.max(0, Math.round(targetMs)), snapped: false, deltaMs: 0 };
}

function findBarNumber(ms, downbeatsMs) {
  if (!Array.isArray(downbeatsMs) || downbeatsMs.length === 0) return null;
  let lo = 0;
  let hi = downbeatsMs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (downbeatsMs[mid] <= ms) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(1, lo);
}

function summarizeWaveformRange(waveform, startMs, endMs) {
  if (!waveform?.lows?.length) return null;
  const winMs = waveform.sampleWindowSizeMs || 20;
  const len = waveform.lows.length;
  const sIdx = Math.max(0, Math.min(len - 1, Math.floor(startMs / winMs)));
  const eIdx = Math.max(sIdx + 1, Math.min(len, Math.ceil(endMs / winMs)));
  let lowSum = 0;
  let midSum = 0;
  let highSum = 0;
  let lowSqSum = 0;
  let lowPeak = 0;
  let count = 0;
  for (let i = sIdx; i < eIdx; i++) {
    const l = waveform.lows[i] ?? 0;
    const m = waveform.mids?.[i] ?? 0;
    const h = waveform.highs?.[i] ?? 0;
    lowSum += l;
    midSum += m;
    highSum += h;
    lowSqSum += l * l;
    if (l > lowPeak) lowPeak = l;
    count++;
  }
  if (count === 0) return null;
  const lowAvg = lowSum / count;
  const midAvg = midSum / count;
  const highAvg = highSum / count;
  const lowStd = Math.sqrt(Math.max(0, lowSqSum / count - lowAvg * lowAvg));
  const normLow = Math.min(1, lowAvg / 180);
  const normMid = Math.min(1, midAvg / 110);
  const normHigh = Math.min(1, highAvg / 110);
  const energy = Math.min(100, Math.round((normLow * 0.45 + normMid * 0.35 + normHigh * 0.2) * 100));
  return {
    lowAvg: Math.round(lowAvg),
    midAvg: Math.round(midAvg),
    highAvg: Math.round(highAvg),
    lowPeak: Math.round(lowPeak),
    drumPunch: Number((lowStd / 64).toFixed(2)),
    energy,
  };
}

// =========================================================
// 3b. Zero-Dependency Protobuf Decoders (MetadataExt 218 & 247)
// =========================================================

function toUint8Array(rawBytes) {
  if (!rawBytes) return null;
  if (rawBytes instanceof Uint8Array) return rawBytes;
  if (Array.isArray(rawBytes)) return Uint8Array.from(rawBytes);
  if (typeof rawBytes === 'string') {
    try {
      return Uint8Array.from(Buffer.from(rawBytes, 'base64'));
    } catch {
      return null;
    }
  }
  if (typeof rawBytes === 'object') {
    if (rawBytes.value) return toUint8Array(rawBytes.value);
    const keys = Object.keys(rawBytes);
    if (keys.length > 0 && /^\d+$/.test(keys[0])) {
      const out = new Uint8Array(keys.length);
      for (const k of keys) {
        const idx = Number(k);
        if (idx >= 0 && idx < out.length) out[idx] = Number(rawBytes[k]) & 0xff;
      }
      return out;
    }
  }
  return null;
}

function readVarint(buf, state) {
  let val = 0;
  let mult = 1;
  while (state.pos < buf.length) {
    const b = buf[state.pos++];
    val += (b & 0x7f) * mult;
    if ((b & 0x80) === 0) return val;
    mult *= 128;
    if (mult > 2 ** 53) break;
  }
  return val;
}

function skipWireField(buf, state, wire) {
  if (wire === 0) readVarint(buf, state);
  else if (wire === 1) state.pos += 8;
  else if (wire === 2) {
    const len = readVarint(buf, state);
    state.pos += len;
  } else if (wire === 5) state.pos += 4;
  else state.pos = buf.length;
}

/**
 * Decodes Spotify MetadataExtension 218 (spotify.playlistmixing.extensions.mixvocalactivity.VocalActivity).
 * Wire format verified on Spotify Desktop 1.3.9:
 *   field 1 (float32): sampleRate (e.g. 22050)
 *   field 2 (varint): version (1)
 *   field 4 (varint): hopSize (e.g. 315 -> frameMs = 14.2857ms)
 *   field 5 (bytes): uint8[] vocal activity frames (0..100)
 */
export function decodeVocalActivityProto(rawExt) {
  const buf = toUint8Array(rawExt);
  if (!buf || buf.length < 6) return null;

  let sampleRate = 22050;
  let version = 1;
  let hopSize = 315;
  let frames = null;

  const state = { pos: 0 };
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  while (state.pos < buf.length) {
    const tag = readVarint(buf, state);
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 5 && state.pos + 4 <= buf.length) {
      sampleRate = dv.getFloat32(state.pos, true);
      state.pos += 4;
    } else if (field === 2 && wire === 0) {
      version = readVarint(buf, state);
    } else if (field === 4 && wire === 0) {
      hopSize = readVarint(buf, state);
    } else if (field === 5 && wire === 2) {
      const len = readVarint(buf, state);
      const end = Math.min(buf.length, state.pos + len);
      frames = buf.subarray(state.pos, end);
      state.pos = end;
    } else {
      skipWireField(buf, state, wire);
    }
  }

  if (!frames || frames.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0 || hopSize <= 0) {
    return null;
  }
  const frameMs = (hopSize / sampleRate) * 1000;
  return {
    sampleRate: Math.round(sampleRate),
    version,
    hopSize,
    frameMs,
    frameCount: frames.length,
    frames,
  };
}

export function getVocalActivityInRange(vocalActivity, startMs, endMs) {
  if (!vocalActivity?.frames?.length || !vocalActivity.frameMs) return null;
  const frames = vocalActivity.frames;
  const i0 = Math.max(0, Math.min(frames.length - 1, Math.floor(startMs / vocalActivity.frameMs)));
  const i1 = Math.max(i0 + 1, Math.min(frames.length, Math.ceil(endMs / vocalActivity.frameMs)));
  let sum = 0;
  let peak = 0;
  let activeCount = 0;
  const total = i1 - i0;
  for (let i = i0; i < i1; i++) {
    const v = frames[i];
    sum += v;
    if (v > peak) peak = v;
    if (v >= 50) activeCount++;
  }
  return {
    avg: Math.round(sum / total),
    peak,
    activeRatio: Number((activeCount / total).toFixed(2)),
  };
}

/**
 * Decodes Spotify MetadataExtension 247 (spotify.playlistmixing.extensions.commontransitionpoint.TransitionPoints).
 * Wire format verified on Spotify Desktop 1.3.9:
 *   repeated field 1 (message):
 *     field 1 (varint): type (1=out, 2=in, etc.)
 *     field 2 (varint): positionMs
 *     field 3 (float64): score/weight
 */
export function decodeCommonTransitionPointsProto(rawExt, maxPoints = 12) {
  const buf = toUint8Array(rawExt);
  if (!buf || buf.length < 4) return [];

  const points = [];
  const state = { pos: 0 };
  while (state.pos < buf.length) {
    const tag = readVarint(buf, state);
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) {
      const len = readVarint(buf, state);
      const end = Math.min(buf.length, state.pos + len);
      const sub = buf.subarray(state.pos, end);
      state.pos = end;

      const s2 = { pos: 0 };
      const dv = new DataView(sub.buffer, sub.byteOffset, sub.byteLength);
      let type = 0;
      let ms = null;
      let score = 0;
      while (s2.pos < sub.length) {
        const t2 = readVarint(sub, s2);
        const f2 = t2 >>> 3;
        const w2 = t2 & 7;
        if (f2 === 1 && w2 === 0) type = readVarint(sub, s2);
        else if (f2 === 2 && w2 === 0) ms = readVarint(sub, s2);
        else if (f2 === 3 && w2 === 1 && s2.pos + 8 <= sub.length) {
          score = dv.getFloat64(s2.pos, true);
          s2.pos += 8;
        } else {
          skipWireField(sub, s2, w2);
        }
      }
      if (ms !== null && Number.isFinite(ms)) {
        points.push({
          type: type === 1 ? 'out' : type === 2 ? 'in' : type,
          ms,
          ts: formatMs(ms),
          score: Number(score.toFixed(5)),
        });
      }
    } else {
      skipWireField(buf, state, wire);
    }
  }

  return points
    .sort((a, b) => b.score - a.score)
    .slice(0, maxPoints);
}

function parseSyncedLyrics(lyricsRaw, downbeatsMs) {
  const lines = lyricsRaw?.lyrics?.lines || lyricsRaw?.lines || [];
  const syncType = lyricsRaw?.lyrics?.syncType || lyricsRaw?.syncType || null;
  const parsed = [];
  for (const line of lines) {
    const words = (line.words || '').trim();
    const ms = Number(line.startTimeMs);
    if (!words || words === '♪' || !Number.isFinite(ms)) continue;
    parsed.push({
      ms,
      ts: formatMs(ms),
      bar: findBarNumber(ms, downbeatsMs),
      text: words,
    });
  }
  return { syncType, lines: parsed };
}

function averageSegmentsFeature(segments, startSec, endSec) {
  if (!Array.isArray(segments) || segments.length === 0) return null;
  const pitches = new Array(12).fill(0);
  const timbre = new Array(12).fill(0);
  let totalWeight = 0;
  let loudSum = 0;

  for (const seg of segments) {
    const s0 = seg.start ?? 0;
    const s1 = s0 + (seg.duration ?? 0);
    if (s1 <= startSec) continue;
    if (s0 >= endSec) break;
    const overlap = Math.min(s1, endSec) - Math.max(s0, startSec);
    if (overlap <= 0) continue;
    if (Array.isArray(seg.pitches) && seg.pitches.length === 12) {
      for (let i = 0; i < 12; i++) pitches[i] += seg.pitches[i] * overlap;
    }
    if (Array.isArray(seg.timbre) && seg.timbre.length === 12) {
      for (let i = 0; i < 12; i++) timbre[i] += seg.timbre[i] * overlap;
    }
    loudSum += (seg.loudness_max ?? -20) * overlap;
    totalWeight += overlap;
  }

  if (totalWeight <= 0) return null;
  for (let i = 0; i < 12; i++) {
    pitches[i] /= totalWeight;
    timbre[i] /= totalWeight;
  }
  return { pitches, timbre, loudnessDb: Number((loudSum / totalWeight).toFixed(1)) };
}

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

// Timbre dims 0..11 have different natural scales (dim 0 is loudness ~0..60, dims 1..11 ~ -100..+100).
// Weight dims 1..11 (spectral brightness, flatness, attack, texture) more strongly than raw loudness.
function timbreSimilarity(tA, tB) {
  if (!tA || !tB || tA.length !== 12 || tB.length !== 12) return 0;
  const w = [0.25, 1.0, 1.0, 0.9, 0.85, 0.85, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5];
  const wa = tA.map((v, i) => v * w[i]);
  const wb = tB.map((v, i) => v * w[i]);
  // Map [-1, 1] cosine into [0, 1]
  return Number(((cosineSimilarity(wa, wb) + 1) / 2).toFixed(3));
}

// =========================================================
// 4. Track DJ Brief Builder (< 2 KB compact intelligence)
// =========================================================

export function buildTrackDjBrief(raw, { includeLyrics = true, maxLyricLines = 120 } = {}) {
  const track = raw?.track || {};
  const attr = raw?.audioAttributes || null;
  const analysis = raw?.audioData || null;
  const waveform = raw?.waveform || null;
  const beatGrid = extractBeatGrid(raw);

  const bpm =
    Number.isFinite(attr?.bpm) && attr.bpm > 0
      ? Number(attr.bpm.toFixed(2))
      : Number.isFinite(analysis?.track?.tempo)
        ? Number(analysis.track.tempo.toFixed(2))
        : null;

  const camelot =
    attr?.key?.camelotKey?.value ||
    pitchClassModeToCamelot(analysis?.track?.key, analysis?.track?.mode) ||
    null;

  const keyName = attr?.key?.key
    ? `${attr.key.key}${
        camelot
          ? camelot.endsWith('A')
            ? ' Minor'
            : ' Major'
          : attr.key.mode === 1
            ? ' Minor'
            : ' Major'
      }`
    : pitchClassModeToKeyName(analysis?.track?.key, analysis?.track?.mode);

  const durationMs =
    track.durationMs ||
    (analysis?.track?.duration ? Math.round(analysis.track.duration * 1000) : null) ||
    (waveform?.lows?.length ? waveform.lows.length * (waveform.sampleWindowSizeMs || 20) : 0);

  const lyricsParsed = parseSyncedLyrics(raw?.lyrics, beatGrid.downbeatsMs);
  const vocalActivity = decodeVocalActivityProto(raw?.vocalActivity);
  const commonTransitionPoints = decodeCommonTransitionPointsProto(raw?.commonTransitionPoints, 10);

  // Build section timeline (prefer audio-analysis sections, fallback to 8-bar slices)
  const rawSections = Array.isArray(analysis?.sections) && analysis.sections.length > 0
    ? analysis.sections.map((s) => ({
        startMs: Math.round((s.start ?? 0) * 1000),
        endMs: Math.round(((s.start ?? 0) + (s.duration ?? 0)) * 1000),
        loudnessDb: Number((s.loudness ?? 0).toFixed(1)),
        tempo: s.tempo ? Number(s.tempo.toFixed(1)) : bpm,
        camelot: pitchClassModeToCamelot(s.key, s.mode) || camelot,
      }))
    : buildFallbackBarSections(beatGrid.downbeatsMs, durationMs, bpm, camelot);

  // Compute global waveform reference to label peaks/breakdowns accurately
  const globalWf = summarizeWaveformRange(waveform, 0, durationMs);
  const globalEnergy = globalWf?.energy ?? 50;
  const globalLow = globalWf?.lowAvg ?? 100;

  const sections = rawSections.map((sec, idx) => {
    const wf = summarizeWaveformRange(waveform, sec.startMs, sec.endMs);
    const secLyrics = lyricsParsed.lines.filter((l) => l.ms >= sec.startMs - 400 && l.ms < sec.endMs);
    const vocalAct = vocalActivity ? getVocalActivityInRange(vocalActivity, sec.startMs, sec.endMs) : null;
    const hasVocals = secLyrics.length > 0 || (lyricsParsed.lines.length === 0 && Boolean(vocalAct && vocalAct.activeRatio >= 0.25));
    const startBar = findBarNumber(sec.startMs, beatGrid.downbeatsMs);
    const endBar = findBarNumber(sec.endMs, beatGrid.downbeatsMs);
    const bars = startBar && endBar ? Math.max(1, endBar - startBar) : null;

    const tags = [];
    if (idx === 0 && sec.startMs < 5000) tags.push('intro');
    if (idx === rawSections.length - 1 && durationMs - sec.endMs < 5000) tags.push('outro');
    if (wf) {
      if (wf.energy >= globalEnergy + 6 && wf.lowAvg >= globalLow * 0.95) tags.push('drop_peak');
      else if (wf.energy <= globalEnergy - 8 || wf.lowAvg < globalLow * 0.55) tags.push('breakdown');
      if (!hasVocals && wf.lowAvg >= globalLow * 0.85 && wf.drumPunch >= 0.65) tags.push('drum_break');
    }
    if (hasVocals) tags.push('vocal');
    else tags.push('instrumental');

    return {
      index: idx,
      startMs: sec.startMs,
      endMs: sec.endMs,
      range: `${formatMs(sec.startMs)}-${formatMs(sec.endMs)}`,
      bars,
      loudnessDb: sec.loudnessDb,
      bands: wf ? { low: wf.lowAvg, mid: wf.midAvg, high: wf.highAvg, energy: wf.energy, drumPunch: wf.drumPunch } : null,
      vocalActivityAvg: vocalAct?.avg ?? null,
      hasVocals,
      tags,
      lyricPreview: secLyrics.length > 0 ? secLyrics[0].text : null,
    };
  });

  // Detect build-ups (sections right before a drop_peak with rising energy)
  for (let i = 0; i < sections.length - 1; i++) {
    if (
      sections[i + 1].tags.includes('drop_peak') &&
      !sections[i].tags.includes('drop_peak') &&
      sections[i].bands &&
      sections[i + 1].bands &&
      sections[i + 1].bands.energy - sections[i].bands.energy >= 8
    ) {
      sections[i].tags.push('build_up');
    }
  }

  // Extract golden Cue Points
  const peakSection = sections.reduce((best, s) => {
    const score = (s.bands?.energy ?? 0) + (s.bands?.low ?? 0) * 0.1;
    const bestScore = (best?.bands?.energy ?? -1) + (best?.bands?.low ?? 0) * 0.1;
    return score > bestScore ? s : best;
  }, null);

  const cuePoints = {
    firstDownbeatMs: beatGrid.downbeatsMs[0] ?? 0,
    endOfFadeInMs: analysis?.track?.end_of_fade_in ? Math.round(analysis.track.end_of_fade_in * 1000) : 0,
    vocalEntryMs: lyricsParsed.lines[0]?.ms ?? null,
    vocalExitMs: lyricsParsed.lines.length ? lyricsParsed.lines[lyricsParsed.lines.length - 1].ms : null,
    peakDropMs: peakSection?.startMs ?? null,
    drumBreaks: sections.filter((s) => s.tags.includes('drum_break')).map((s) => ({ startMs: s.startMs, endMs: s.endMs, range: s.range })),
    breakdowns: sections.filter((s) => s.tags.includes('breakdown')).map((s) => ({ startMs: s.startMs, endMs: s.endMs, range: s.range })),
    outroStartMs:
      (analysis?.track?.start_of_fade_out ? Math.round(analysis.track.start_of_fade_out * 1000) : null) ??
      sections[sections.length - 1]?.startMs ??
      null,
    ...(commonTransitionPoints.length ? { spotifyCommonTransitionPoints: commonTransitionPoints } : {}),
  };

  return {
    track: {
      uri: track.uri || raw?.uri || null,
      name: track.name || null,
      artists: track.artists || [],
      durationMs,
      duration: formatMs(durationMs),
    },
    dj: {
      bpm,
      key: keyName,
      camelot,
      compatibleCamelot: getCompatibleCamelotKeys(camelot),
      beatsPerBar: beatGrid.beatsPerBar,
      totalBars: beatGrid.downbeatsMs.length,
      mixable: raw?.mixable ?? null,
      speedable: raw?.speedable ?? null,
      hasAcousticVocalActivity: Boolean(vocalActivity),
      loudnessDb: analysis?.track?.loudness ? Number(analysis.track.loudness.toFixed(1)) : null,
      overallBands: globalWf,
    },
    cuePoints,
    sections,
    lyrics: includeLyrics
      ? {
          syncType: lyricsParsed.syncType,
          totalLines: lyricsParsed.lines.length,
          lines: lyricsParsed.lines.slice(0, maxLyricLines),
        }
      : {
          syncType: lyricsParsed.syncType,
          totalLines: lyricsParsed.lines.length,
          omitted: true,
        },
  };
}

function buildFallbackBarSections(downbeatsMs, durationMs, bpm, camelot) {
  if (Array.isArray(downbeatsMs) && downbeatsMs.length >= 8) {
    const out = [];
    for (let i = 0; i < downbeatsMs.length; i += 8) {
      const startMs = downbeatsMs[i];
      const endMs = downbeatsMs[Math.min(i + 8, downbeatsMs.length - 1)] || durationMs;
      if (endMs > startMs) {
        out.push({ startMs, endMs, loudnessDb: null, tempo: bpm, camelot });
      }
    }
    return out;
  }
  const step = 15000;
  const out = [];
  for (let t = 0; t < durationMs; t += step) {
    out.push({ startMs: t, endMs: Math.min(durationMs, t + step), loudnessDb: null, tempo: bpm, camelot });
  }
  return out;
}

// =========================================================
// 5. Dual-Track DSP Matcher & Wordplay Anchor Finder
// =========================================================

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'your', 'you', 'are', 'was',
  'were', 'but', 'not', 'all', 'can', 'her', 'his', 'she', 'him', 'out', 'one', 'our', 'get',
  'got', 'just', 'like', 'know', 'yeah', 'ooh', 'uhh', 'whoa', 'hey', 'what', 'when', 'where',
  'will', 'been', 'into', 'they', 'them', 'then', 'than', 'dont', 'cant', 'wont', 'aint',
  'gonna', 'wanna', 'gotta', 'im', 'ive', 'youre', 'its', 'thats', 'about', 'there', 'here',
]);

function extractWordTokens(line) {
  return String(line || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function findWordplayHooks(lyricsA, lyricsB, maxHooks = 12) {
  if (!lyricsA?.length || !lyricsB?.length) return [];
  const indexB = new Map();
  for (const line of lyricsB) {
    for (const tok of new Set(extractWordTokens(line.text))) {
      if (!indexB.has(tok)) indexB.set(tok, []);
      if (indexB.get(tok).length < 3) indexB.get(tok).push(line);
    }
  }

  const hooks = [];
  const seenWords = new Set();
  // Prefer lines in second half of Track A and first half of Track B
  for (const lineA of lyricsA) {
    for (const tok of new Set(extractWordTokens(lineA.text))) {
      if (seenWords.has(tok)) continue;
      const matchesB = indexB.get(tok);
      if (!matchesB) continue;
      seenWords.add(tok);
      hooks.push({
        word: tok,
        trackA: { ms: lineA.ms, ts: lineA.ts, bar: lineA.bar, line: lineA.text },
        trackB: { ms: matchesB[0].ms, ts: matchesB[0].ts, bar: matchesB[0].bar, line: matchesB[0].text },
      });
      if (hooks.length >= maxHooks) return hooks;
    }
  }
  return hooks;
}

function buildBarWindows(raw, fullLyricsLines, windowBars = 4, stepBars = 4) {
  const beatGrid = extractBeatGrid(raw);
  const downbeats = beatGrid.downbeatsMs;
  const segments = raw?.audioData?.segments || [];
  const waveform = raw?.waveform || null;
  const lyrics = Array.isArray(fullLyricsLines) ? fullLyricsLines : [];
  const vocalActivity = lyrics.length === 0 ? decodeVocalActivityProto(raw?.vocalActivity) : null;

  const windows = [];
  if (downbeats.length >= windowBars + 1) {
    for (let i = 0; i + windowBars < downbeats.length; i += stepBars) {
      const startMs = downbeats[i];
      const endMs = downbeats[i + windowBars];
      if (endMs - startMs < 1500) continue;
      const wf = summarizeWaveformRange(waveform, startMs, endMs);
      const feat = averageSegmentsFeature(segments, startMs / 1000, endMs / 1000);
      const va = vocalActivity ? getVocalActivityInRange(vocalActivity, startMs, endMs) : null;
      const hasVocals = lyrics.some((l) => l.ms >= startMs - 300 && l.ms < endMs) || Boolean(va && va.activeRatio >= 0.25);
      windows.push({
        barStart: i + 1,
        bars: windowBars,
        startMs,
        endMs,
        range: `${formatMs(startMs)}-${formatMs(endMs)}`,
        wf,
        feat,
        hasVocals,
      });
    }
  }
  return windows;
}

function computeGrooveSimilarity(wfA, wfB) {
  if (!wfA || !wfB) return 0.5;
  const vecA = [wfA.lowAvg / 255, wfA.midAvg / 255, wfA.highAvg / 255, Math.min(1, wfA.drumPunch / 1.5)];
  const vecB = [wfB.lowAvg / 255, wfB.midAvg / 255, wfB.highAvg / 255, Math.min(1, wfB.drumPunch / 1.5)];
  const cos = cosineSimilarity(vecA, vecB);
  const energyDiff = Math.abs(wfA.energy - wfB.energy) / 100;
  return Number(Math.max(0, Math.min(1, cos * 0.75 + (1 - energyDiff) * 0.25)).toFixed(3));
}

export function formatNativeTransitionSummary(transition) {
  if (!transition) return null;
  const o = transition.overlap || {};
  const p = transition.preset || {};
  return {
    startAMs: o.startAMs ?? null,
    startATs: o.startAMs != null ? formatMs(o.startAMs) : null,
    startBMs: o.startBMs ?? null,
    startBTs: o.startBMs != null ? formatMs(o.startBMs) : null,
    durationMs: o.durationMs ?? null,
    durationBars: o.durationBars ?? null,
    isBeatmatched: Boolean(o.isBeatmatched),
    bpmA: o.bpmA ? Number(o.bpmA.toFixed(2)) : null,
    bpmB: o.bpmB ? Number(o.bpmB.toFixed(2)) : null,
    speedA: o.speedA ?? 1,
    speedB: o.speedB ? Number(o.speedB.toFixed(4)) : 1,
    preset: {
      id: p.id ?? null,
      name: styleIdToName(DJ_PRESETS, p.id),
      volumeStyle: styleIdToName(DJ_VOLUME_STYLES, p.volumeStyleOverride?.id),
      eqStyle: styleIdToName(DJ_EQ_STYLES, p.eqStyleOverride?.id),
      filterFxStyle: styleIdToName(DJ_FILTER_FX_STYLES, p.filterFxStyleOverride?.id),
      tailFxStyle: styleIdToName(DJ_TAIL_FX_STYLES, p.fxStyleOverride?.id),
      loopingStyle: styleIdToName(DJ_LOOPING_STYLES, p.loopingStyleOverride?.id),
      jogwheelStyle: styleIdToName(DJ_JOGWHEEL_STYLES, p.jogwheelStyleOverride?.id),
      hasLoopBlocks: Boolean(p.loopingOutBlocksOverride?.blocks?.length),
      hasCustomCurves: Boolean(
        p.volumeOutCurveOverride ||
          p.volumeInCurveOverride ||
          p.eqOutCurveOverrides ||
          p.eqInCurveOverrides ||
          p.filterOutCurveOverrides ||
          p.filterInCurveOverrides ||
          p.fxOutCurveOverrides ||
          p.fxInCurveOverrides
      ),
    },
  };
}

export function analyzeDjTransition(rawA, rawB, nativeCandidates = null, { includeLyrics = true, topMatches = 5 } = {}) {
  const briefA = buildTrackDjBrief(rawA, { includeLyrics, maxLyricLines: 180 });
  const briefB = buildTrackDjBrief(rawB, { includeLyrics, maxLyricLines: 180 });

  // Always use full untrimmed synced lyrics for vocal clash & Wordplay detection
  const fullLyricsA = parseSyncedLyrics(rawA?.lyrics, extractBeatGrid(rawA).downbeatsMs).lines;
  const fullLyricsB = parseSyncedLyrics(rawB?.lyrics, extractBeatGrid(rawB).downbeatsMs).lines;

  const harmonic = computeHarmonicCompatibility(briefA.dj.camelot, briefB.dj.camelot);
  const bpm = computeBpmCompatibility(briefA.dj.bpm, briefB.dj.bpm);

  const windowsA = buildBarWindows(rawA, fullLyricsA, 4, 4);
  const windowsB = buildBarWindows(rawB, fullLyricsB, 4, 4);

  const durA = briefA.track.durationMs || 1;
  const durB = briefB.track.durationMs || 1;

  // Score pairs where Track A is past 20% and Track B is before 75% (practical DJ transition regions)
  const candA = windowsA.filter((w) => w.startMs >= durA * 0.2);
  const candB = windowsB.filter((w) => w.startMs <= durB * 0.75);
  const poolA = candA.length ? candA : windowsA;
  const poolB = candB.length ? candB : windowsB;

  const timbrePairs = [];
  const groovePairs = [];
  const cleanMixPairs = [];

  for (const wA of poolA) {
    for (const wB of poolB) {
      const pitchSim =
        wA.feat && wB.feat ? Number(cosineSimilarity(wA.feat.pitches, wB.feat.pitches).toFixed(3)) : null;
      const timbreSim =
        wA.feat && wB.feat ? timbreSimilarity(wA.feat.timbre, wB.feat.timbre) : null;
      const grooveSim = computeGrooveSimilarity(wA.wf, wB.wf);
      const vocalClash = wA.hasVocals && wB.hasVocals;

      const entry = {
        trackA: {
          startMs: wA.startMs,
          range: wA.range,
          bar: wA.barStart,
          hasVocals: wA.hasVocals,
          energy: wA.wf?.energy ?? null,
          low: wA.wf?.lowAvg ?? null,
          mid: wA.wf?.midAvg ?? null,
        },
        trackB: {
          startMs: wB.startMs,
          range: wB.range,
          bar: wB.barStart,
          hasVocals: wB.hasVocals,
          energy: wB.wf?.energy ?? null,
          low: wB.wf?.lowAvg ?? null,
          mid: wB.wf?.midAvg ?? null,
        },
        pitchSim,
        timbreSim,
        grooveSim,
        vocalClash,
      };

      if (pitchSim !== null && timbreSim !== null) {
        const timbreScore = timbreSim * 0.55 + pitchSim * 0.35 + grooveSim * 0.1 - (vocalClash ? 0.12 : 0);
        timbrePairs.push({ ...entry, score: Number(timbreScore.toFixed(3)) });
      }

      const bothHaveDrums = (wA.wf?.lowAvg ?? 0) >= 55 && (wB.wf?.lowAvg ?? 0) >= 55;
      if (bothHaveDrums) {
        const drumScore = grooveSim * 0.65 + (pitchSim ?? 0.5) * 0.2 + (!vocalClash ? 0.15 : 0);
        groovePairs.push({ ...entry, score: Number(drumScore.toFixed(3)) });
      }

      if (!vocalClash) {
        // Prefer second half of A -> first 35% of B for natural phrasing
        const posBonus = (wA.startMs >= durA * 0.55 ? 0.12 : 0) + (wB.startMs <= durB * 0.35 ? 0.12 : 0);
        const cleanScore =
          grooveSim * 0.4 + (pitchSim ?? 0.5) * 0.3 + (timbreSim ?? 0.5) * 0.2 + posBonus;
        cleanMixPairs.push({ ...entry, score: Number(cleanScore.toFixed(3)) });
      }
    }
  }

  const pickTopDiverse = (list, limit) => {
    list.sort((a, b) => b.score - a.score);
    const chosen = [];
    for (const item of list) {
      const tooClose = chosen.some(
        (c) =>
          Math.abs(c.trackA.startMs - item.trackA.startMs) < 8000 &&
          Math.abs(c.trackB.startMs - item.trackB.startMs) < 8000
      );
      if (!tooClose) chosen.push(item);
      if (chosen.length >= limit) break;
    }
    return chosen;
  };

  const wordplayHooks = findWordplayHooks(fullLyricsA, fullLyricsB);

  return {
    compatibility: {
      harmonic,
      bpm,
      bothMixable: Boolean(briefA.dj.mixable && briefB.dj.mixable),
    },
    nativeSpotifyCandidates: nativeCandidates
      ? {
          autoTransition: formatNativeTransitionSummary(nativeCandidates.autoTransition),
          longBeatmatchedCandidate: formatNativeTransitionSummary(nativeCandidates.beatmatchedCandidate),
          beatmatchOverrideAllowed: Boolean(nativeCandidates.beatmatchOverrideAllowed),
        }
      : null,
    djOpportunities: {
      sameInstrumentOrChordAnchors: pickTopDiverse(timbrePairs, topMatches),
      sameGrooveOrDrumSwitches: pickTopDiverse(groovePairs, topMatches),
      cleanVocalFreeMixZones: pickTopDiverse(cleanMixPairs, topMatches),
      wordplaySharedWords: wordplayHooks,
    },
    trackA: {
      track: briefA.track,
      dj: briefA.dj,
      cuePoints: briefA.cuePoints,
      sections: briefA.sections,
      lyrics: briefA.lyrics,
    },
    trackB: {
      track: briefB.track,
      dj: briefB.dj,
      cuePoints: briefB.cuePoints,
      sections: briefB.sections,
      lyrics: briefB.lyrics,
    },
    availableStyles: getDjStyleCatalog(),
  };
}

// =========================================================
// 6. Playlist Global DJ Arc Analyzer
// =========================================================

export function analyzePlaylistDjArc(playlistMeta, tracks) {
  const validBpms = tracks.map((t) => t.bpm).filter((b) => Number.isFinite(b) && b > 0);
  const mixableCount = tracks.filter((t) => t.mixable === true).length;

  const transitions = [];
  const roughTransitions = [];
  for (let i = 0; i < tracks.length - 1; i++) {
    const a = tracks[i];
    const b = tracks[i + 1];
    const harm = computeHarmonicCompatibility(a.camelot, b.camelot);
    const bpmCompat = computeBpmCompatibility(a.bpm, b.bpm);
    const flowScore = Number(
      (
        (harm.score ?? 0.5) * 0.5 +
        (bpmCompat.rating === 'locked'
          ? 1.0
          : bpmCompat.rating === 'natural_beatmatch'
            ? 0.85
            : bpmCompat.rating === 'stretchable_beatmatch'
              ? 0.6
              : 0.25) *
          0.5
      ).toFixed(2)
    );
    const tInfo = {
      index: i,
      from: { name: a.name, uri: a.uri, uid: a.uid, bpm: a.bpm, camelot: a.camelot },
      to: { name: b.name, uri: b.uri, uid: b.uid, bpm: b.bpm, camelot: b.camelot },
      harmonicRelation: harm.relation,
      bpmRating: bpmCompat.rating,
      bpmDelta: bpmCompat.deltaBpm ?? null,
      flowScore,
    };
    transitions.push(tInfo);
    if (flowScore < 0.6) roughTransitions.push(tInfo);
  }

  return {
    playlist: playlistMeta,
    summary: {
      analyzedCount: tracks.length,
      mixableCount,
      bpmRange: validBpms.length
        ? { min: Number(Math.min(...validBpms).toFixed(1)), max: Number(Math.max(...validBpms).toFixed(1)) }
        : null,
      averageFlowScore: transitions.length
        ? Number((transitions.reduce((s, t) => s + t.flowScore, 0) / transitions.length).toFixed(2))
        : null,
      roughTransitionCount: roughTransitions.length,
    },
    tracks,
    transitions,
  };
}
