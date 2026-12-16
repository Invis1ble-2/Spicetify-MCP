import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeDjTransition,
  analyzePlaylistDjArc,
  buildCurveTemplateOverrides,
  buildSpotifyCurveProto,
  buildTrackDjBrief,
  compileCustomCurves,
  computeBpmCompatibility,
  computeHarmonicCompatibility,
  decodeCommonTransitionPointsProto,
  decodeVocalActivityProto,
  DJ_EQ_STYLES,
  DJ_FILTER_FX_STYLES,
  DJ_JOGWHEEL_STYLES,
  DJ_LOOPING_STYLES,
  DJ_PRESETS,
  DJ_VOLUME_STYLES,
  evaluateSpotifyCurve,
  getCompatibleCamelotKeys,
  getVocalActivityInRange,
  pitchClassModeToCamelot,
  resolveStyleId,
  snapMsToBeatGrid,
} from '../server/dj-analyzer.mjs';
import { loadGraphQLHashes } from '../server/hash-loader.mjs';
import { renderTrackWaveformPng, renderTransitionWaveformPng } from '../server/waveform-renderer.mjs';

function makeSyntheticTrack(uri, name, { bpm = 128, camelot = '7A', sharedWord = 'midnight', highLows = true } = {}) {
  const beatDur = 60 / bpm;
  const beats = [];
  for (let i = 0; i < 64; i++) {
    beats.push({
      time: Number((i * beatDur).toFixed(3)),
      value: (i % 4) + 1,
      beatConfidence: 1,
      downbeatConfidence: i % 4 === 0 ? 1 : 0,
    });
  }
  const durationSec = 64 * beatDur;
  const frameCount = Math.ceil((durationSec * 1000) / 20);
  const lows = new Array(frameCount).fill(highLows ? 180 : 40).map((v, i) => (i % 25 < 5 ? v + 50 : v));
  const mids = new Array(frameCount).fill(110);
  const highs = new Array(frameCount).fill(95);

  const sections = [
    { start: 0, duration: beatDur * 16, loudness: -10, tempo: bpm, key: 2, mode: 0 },
    { start: beatDur * 16, duration: beatDur * 16, loudness: -5, tempo: bpm, key: 2, mode: 0 },
    { start: beatDur * 32, duration: beatDur * 16, loudness: -4, tempo: bpm, key: 2, mode: 0 },
    { start: beatDur * 48, duration: beatDur * 16, loudness: -9, tempo: bpm, key: 2, mode: 0 },
  ];

  const segments = [];
  for (let t = 0; t < durationSec; t += 0.5) {
    segments.push({
      start: t,
      duration: 0.5,
      loudness_max: -6,
      pitches: [0.1, 0.05, 1.0, 0.1, 0.05, 0.8, 0.1, 0.05, 0.1, 0.7, 0.05, 0.1],
      timbre: [45, 25, -20, 15, 30, -10, 12, -25, -15, 5, -8, 4],
    });
  }

  return {
    uri,
    track: { uri, name, artists: [{ name: 'Test Artist' }], durationMs: Math.round(durationSec * 1000) },
    mixable: true,
    audioAttributes: { bpm, key: { key: 'D', mode: 0, camelotKey: { value: camelot } } },
    beats: { beatsPerBar: 4, beats },
    waveform: { sampleRate: 44100, sampleWindowSizeMs: 20, lows, mids, highs },
    audioData: {
      track: { tempo: bpm, key: 2, mode: 0, duration: durationSec, loudness: -6.5, end_of_fade_in: 0, start_of_fade_out: durationSec - 4 },
      sections,
      segments,
    },
    lyrics: {
      lyrics: {
        syncType: 'LINE_SYNCED',
        lines: [
          { startTimeMs: String(Math.round(beatDur * 18 * 1000)), words: `Dancing through the ${sharedWord} lights` },
          { startTimeMs: String(Math.round(beatDur * 22 * 1000)), words: 'Hands up feel the bassline drop' },
        ],
      },
    },
  };
}

test('resolveStyleId maps exact names, aliases, and numeric IDs', () => {
  assert.equal(resolveStyleId(DJ_PRESETS, 'BassSwap'), 3);
  assert.equal(resolveStyleId(DJ_PRESETS, 'echo_cut'), 15);
  assert.equal(resolveStyleId(DJ_EQ_STYLES, 'center_bass_swap'), 4);
  assert.equal(resolveStyleId(DJ_VOLUME_STYLES, 'smooth_crossfade'), 6);
  assert.equal(resolveStyleId(DJ_FILTER_FX_STYLES, 'hp-fi_lp-fo'), 12);
  assert.equal(resolveStyleId(DJ_LOOPING_STYLES, 'HalvingEnd'), 5);
  assert.equal(resolveStyleId(DJ_LOOPING_STYLES, 8), 8);
  assert.throws(() => resolveStyleId(DJ_PRESETS, 'NonExistentStyle'));
});

test('Camelot wheel & BPM compatibility handle harmonic relations and half/double-time', () => {
  assert.equal(pitchClassModeToCamelot(2, 0), '7A'); // D minor
  assert.equal(pitchClassModeToCamelot(0, 1), '8B'); // C major
  assert.deepEqual(getCompatibleCamelotKeys('7A'), ['7A', '8A', '6A', '7B', '9A']);

  assert.equal(computeHarmonicCompatibility('7A', '7A').relation, 'exact_match');
  assert.equal(computeHarmonicCompatibility('7A', '8A').relation, 'fifth_up_lift');
  assert.equal(computeHarmonicCompatibility('7A', '7B').relation, 'relative_major_minor');
  assert.equal(computeHarmonicCompatibility('7A', '1A').relation, 'harmonic_clash_prefer_cut_or_drum_break');

  const doubleTime = computeBpmCompatibility(140, 70);
  assert.equal(doubleTime.mode, 'double_time_B');
  assert.equal(doubleTime.rating, 'locked');
  assert.equal(doubleTime.compatible, true);

  const natural = computeBpmCompatibility(128, 134);
  assert.equal(natural.rating, 'natural_beatmatch');
});

test('snapMsToBeatGrid snaps accurately to nearest beat or downbeat within tolerance', () => {
  const grid = { beatsMs: [0, 500, 1000, 1500, 2000], downbeatsMs: [0, 2000] };
  assert.equal(snapMsToBeatGrid(1040, grid).snappedMs, 1000);
  assert.equal(snapMsToBeatGrid(1850, grid, { preferDownbeat: true }).snappedMs, 2000);
  const far = snapMsToBeatGrid(5000, grid, { maxSnapMs: 300 });
  assert.equal(far.snapped, false);
  assert.equal(far.snappedMs, 5000);
});

test('buildTrackDjBrief and analyzeDjTransition extract sections, DSP anchors, and Wordplay hooks', () => {
  const rawA = makeSyntheticTrack('spotify:track:aaa', 'Track A', { bpm: 128, camelot: '7A', sharedWord: 'midnight' });
  const rawB = makeSyntheticTrack('spotify:track:bbb', 'Track B', { bpm: 132, camelot: '8A', sharedWord: 'midnight' });

  const briefA = buildTrackDjBrief(rawA);
  assert.equal(briefA.dj.bpm, 128);
  assert.equal(briefA.dj.camelot, '7A');
  assert.equal(briefA.sections.length, 4);
  assert.equal(briefA.lyrics.totalLines, 2);
  assert.ok(briefA.sections[0].tags.includes('intro'));
  assert.ok(briefA.sections[3].tags.includes('outro'));

  const analysis = analyzeDjTransition(rawA, rawB, null, { topMatches: 3 });
  assert.equal(analysis.compatibility.harmonic.relation, 'fifth_up_lift');
  assert.equal(analysis.compatibility.bpm.compatible, true);
  assert.ok(analysis.djOpportunities.sameInstrumentOrChordAnchors.length > 0);
  assert.ok(analysis.djOpportunities.sameInstrumentOrChordAnchors[0].timbreSim > 0.95);
  assert.ok(analysis.djOpportunities.sameGrooveOrDrumSwitches.length > 0);
  assert.ok(analysis.djOpportunities.wordplaySharedWords.some((h) => h.word === 'midnight'));
  assert.ok(analysis.availableStyles.loopingStyles.includes('HalvingEnd'));
});

test('analyzePlaylistDjArc scores adjacent transitions and flags rough jumps', () => {
  const arc = analyzePlaylistDjArc({ uri: 'spotify:playlist:1', name: 'Set' }, [
    { uri: 'spotify:track:1', uid: 'u1', name: 'A', bpm: 124, camelot: '7A', mixable: true },
    { uri: 'spotify:track:2', uid: 'u2', name: 'B', bpm: 126, camelot: '8A', mixable: true },
    { uri: 'spotify:track:3', uid: 'u3', name: 'C', bpm: 175, camelot: '2A', mixable: true },
  ]);
  assert.equal(arc.summary.analyzedCount, 3);
  assert.equal(arc.transitions.length, 2);
  assert.ok(arc.transitions[0].flowScore >= 0.85);
  assert.ok(arc.transitions[1].flowScore < 0.5);
  assert.equal(arc.summary.roughTransitionCount, 1);
});

test('custom curve builder, zero-hole templates, and PNG 3-band waveform renderers work cleanly', () => {
  const stepCurve = buildSpotifyCurveProto([
    { position: 0, value: 0.5 },
    { position: 0.5, value: 0.5 },
    { position: 0.5, value: 0 },
    { position: 1, value: 0 },
  ]);
  assert.equal(evaluateSpotifyCurve(stepCurve, 0.25), 0.5);
  assert.equal(evaluateSpotifyCurve(stepCurve, 0.75), 0);
  assert.ok(stepCurve.curves.every((seg) => seg.end > seg.start), 'no zero-width degenerate segments');

  const tpl = buildCurveTemplateOverrides('hard_drum_swap', { swapAt: 0.5 });
  assert.ok(tpl.volumeOutCurveOverride);
  assert.ok(tpl.eqOutCurveOverrides.low);
  assert.ok(tpl.eqInCurveOverrides.low);
  assert.deepEqual(tpl.filterFxStyleOverride, { id: 0 });
  assert.equal(tpl.filterOutCurveOverrides, undefined);
  assert.equal(evaluateSpotifyCurve(tpl.eqOutCurveOverrides.low, 0.25), 0.5);
  assert.equal(evaluateSpotifyCurve(tpl.eqInCurveOverrides.low, 0.75), 0.5);

  const echoTpl = buildCurveTemplateOverrides('clean_cut_echo', { swapAt: 0.5 });
  assert.deepEqual(echoTpl.fxStyleOverride, { id: 4 });
  assert.ok(echoTpl.fxOutCurveOverrides.echoDryWet);

  const custom = compileCustomCurves({
    volumeOut: [{ position: 0, value: 1 }, { position: 1, value: 0, smooth: true }],
    eqIn: { low: [{ position: 0, value: 0.5 }, { position: 1, value: 0.5 }] },
  });
  assert.ok(custom.volumeOutCurveOverride);
  assert.ok(custom.eqInCurveOverrides.low);

  const rawA = makeSyntheticTrack('spotify:track:aaa', 'Track A', { bpm: 128, camelot: '7A' });
  const rawB = makeSyntheticTrack('spotify:track:bbb', 'Track B', { bpm: 128, camelot: '8A' });
  const briefA = buildTrackDjBrief(rawA);
  const briefB = buildTrackDjBrief(rawB);

  const trackPng = renderTrackWaveformPng(rawA, briefA);
  assert.deepEqual([...trackPng.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]); // valid PNG header

  const { pngBuffer, diagnostics } = renderTransitionWaveformPng(
    rawA,
    rawB,
    briefA,
    briefB,
    {
      overlap: { startAMs: 7500, startBMs: 0, durationMs: 7500, durationBars: 4, speedB: 1 },
      preset: { id: 3, ...tpl },
    }
  );
  assert.deepEqual([...pngBuffer.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(diagnostics.drumHolePercent, 0); // zero drum hole with hard_drum_swap!
  assert.ok(diagnostics.warnings?.some((w) => w.includes('500ms pre-roll')));
});

test('DJ jogwheel styles, 218 VocalActivity & 247 TransitionPoints protobuf decoders, and hash-loader work', () => {
  assert.equal(resolveStyleId(DJ_JOGWHEEL_STYLES, 'Spinback2Beat'), 2);
  assert.equal(resolveStyleId(DJ_JOGWHEEL_STYLES, 'backspin'), 2);
  assert.equal(resolveStyleId(DJ_JOGWHEEL_STYLES, 'vinyl_brake'), 6);
  assert.equal(resolveStyleId(DJ_JOGWHEEL_STYLES, 'slow_brake'), 7);

  // Real Spotify 1.3.9 wire format for MetadataExtension 218 (sampleRate=22050, version=1, hopSize=315, 6 frames)
  const vocalBytes = Uint8Array.from([13, 0, 68, 172, 70, 16, 1, 32, 187, 2, 42, 6, 10, 90, 95, 80, 5, 0]);
  const va = decodeVocalActivityProto(Buffer.from(vocalBytes).toString('base64'));
  assert.equal(va.sampleRate, 22050);
  assert.equal(va.hopSize, 315);
  assert.equal(va.frameCount, 6);
  assert.ok(Math.abs(va.frameMs - 14.2857) < 0.01);
  const midRange = getVocalActivityInRange(va, 15, 55);
  assert.ok(midRange.avg >= 80 && midRange.activeRatio >= 0.9);

  // Real Spotify 1.3.9 wire format for MetadataExtension 247 (type=1 out, ms=121886, score~0.00549)
  const tpBytes = Uint8Array.from([10, 15, 8, 1, 16, 158, 184, 7, 25, 23, 104, 129, 22, 104, 129, 118, 63]);
  const pts = decodeCommonTransitionPointsProto(Buffer.from(tpBytes).toString('base64'));
  assert.equal(pts.length, 1);
  assert.equal(pts[0].type, 'out');
  assert.equal(pts[0].ms, 121886);
  assert.ok(pts[0].score > 0.005 && pts[0].score < 0.006);

  // Verify un-lyriced acoustic vocal clash fallback in waveform renderer
  const rawA = makeSyntheticTrack('spotify:track:aaa', 'Track A', { bpm: 128, camelot: '7A' });
  const rawB = makeSyntheticTrack('spotify:track:bbb', 'Track B', { bpm: 128, camelot: '8A' });
  rawA.lyrics = null;
  rawB.lyrics = null;
  // Build 2000 active frames (value=90) at 14.2857ms = ~28.5s
  const bigFrames = new Uint8Array(2000).fill(90);
  const header = Uint8Array.from([13, 0, 68, 172, 70, 16, 1, 32, 187, 2, 42, 0xd0, 0x0f]); // len=2000 (0xd0 0x0f)
  const fullVocalBuf = Buffer.concat([Buffer.from(header), Buffer.from(bigFrames)]);
  rawA.vocalActivity = fullVocalBuf.toString('base64');
  rawB.vocalActivity = fullVocalBuf.toString('base64');

  const { diagnostics } = renderTransitionWaveformPng(
    rawA,
    rawB,
    buildTrackDjBrief(rawA),
    buildTrackDjBrief(rawB),
    {
      overlap: { startAMs: 7500, startBMs: 1875, durationMs: 7500, durationBars: 4, speedB: 1 },
      preset: { id: 1, filterFxStyleOverride: { id: 0 } },
    }
  );
  assert.equal(diagnostics.vocalClashPercent, 100);
  assert.equal(diagnostics.warnings, undefined); // startBMs=1875 >= 500 -> no pre-roll warning!

  // Verify hash-loader extracts all v0.3 GraphQL queries if Spotify XPUI exists locally
  const hashes = loadGraphQLHashes();
  if (Object.keys(hashes).length > 0) {
    assert.ok(hashes.searchDesktop?.sha256Hash);
    assert.ok(hashes.getTrack?.sha256Hash);
    assert.ok(hashes.getAlbum?.sha256Hash);
    assert.ok(hashes.queryTrackCreditsGroupedModal?.sha256Hash);
    assert.ok(hashes.userTopContent?.sha256Hash);
  }
});
