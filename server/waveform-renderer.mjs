// Zero-dependency pure Node.js PNG renderer for Spotify 3-band DJ waveforms,
// beat grids, vocal activity strips, and overlaid Volume/EQ/Filter automation curves.

import zlib from 'node:zlib';
import {
  decodeVocalActivityProto,
  evaluateSpotifyCurve,
  extractBeatGrid,
  formatMs,
  getVocalActivityInRange,
} from './dj-analyzer.mjs';

// =========================================================
// 1. Minimal Zero-Dep RGB PNG Encoder (zlib + CRC32)
// =========================================================

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function encodeRgbPng(width, height, rgb) {
  const rowBytes = width * 3;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (rowBytes + 1);
    raw[rowStart] = 0; // filter type None
    rgb.copy(raw, rowStart + 1, y * rowBytes, (y + 1) * rowBytes);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

// =========================================================
// 2. Tiny Canvas Buffer + 5x7 Pixel Font
// =========================================================

const FONT_5X7 = {
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x0e, 0x11, 0x01, 0x06, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0e],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  ':': [0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x00],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x04, 0x04],
  '-': [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  '+': [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
  '/': [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  '=': [0x00, 0x00, 0x1f, 0x00, 0x1f, 0x00, 0x00],
  '|': [0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '[': [0x0e, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0e],
  ']': [0x0e, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0e],
  '#': [0x0a, 0x1f, 0x0a, 0x0a, 0x1f, 0x0a, 0x00],
  '%': [0x19, 0x19, 0x02, 0x04, 0x08, 0x13, 0x13],
  '>': [0x10, 0x08, 0x04, 0x02, 0x04, 0x08, 0x10],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  ',': [0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08],
  '@': [0x0e, 0x11, 0x17, 0x15, 0x17, 0x10, 0x0e],
};

class PixelCanvas {
  constructor(width, height, bg = [18, 18, 22]) {
    this.w = width;
    this.h = height;
    this.buf = Buffer.alloc(width * height * 3);
    this.fillRect(0, 0, width, height, bg);
  }

  blendPixel(x, y, rgb, alpha = 1) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    const idx = (iy * this.w + ix) * 3;
    if (alpha >= 0.999) {
      this.buf[idx] = rgb[0];
      this.buf[idx + 1] = rgb[1];
      this.buf[idx + 2] = rgb[2];
      return;
    }
    const inv = 1 - alpha;
    this.buf[idx] = Math.round(this.buf[idx] * inv + rgb[0] * alpha);
    this.buf[idx + 1] = Math.round(this.buf[idx + 1] * inv + rgb[1] * alpha);
    this.buf[idx + 2] = Math.round(this.buf[idx + 2] * inv + rgb[2] * alpha);
  }

  fillRect(x, y, w, h, rgb, alpha = 1) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.ceil(x + w));
    const y1 = Math.min(this.h, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.blendPixel(px, py, rgb, alpha);
      }
    }
  }

  drawVLine(x, y0, y1, rgb, alpha = 1, dashed = false) {
    const ix = Math.round(x);
    const sy = Math.max(0, Math.floor(Math.min(y0, y1)));
    const ey = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1)));
    for (let y = sy; y <= ey; y++) {
      if (dashed && ((y >> 2) & 1) === 1) continue;
      this.blendPixel(ix, y, rgb, alpha);
    }
  }

  drawHLine(x0, x1, y, rgb, alpha = 1) {
    const iy = Math.round(y);
    const sx = Math.max(0, Math.floor(Math.min(x0, x1)));
    const ex = Math.min(this.w - 1, Math.ceil(Math.max(x0, x1)));
    for (let x = sx; x <= ex; x++) {
      this.blendPixel(x, iy, rgb, alpha);
    }
  }

  drawLine(x0, y0, x1, y1, rgb, thickness = 2, alpha = 1) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    const r = Math.max(0, Math.floor(thickness / 2));
    for (let i = 0; i <= steps; i++) {
      const px = x0 + (dx * i) / steps;
      const py = y0 + (dy * i) / steps;
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          this.blendPixel(px + ox, py + oy, rgb, alpha);
        }
      }
    }
  }

  drawText(text, x, y, rgb = [235, 235, 240], scale = 1) {
    const str = String(text || '').toUpperCase();
    let cx = Math.round(x);
    const cy = Math.round(y);
    for (const ch of str) {
      const glyph = FONT_5X7[ch] || FONT_5X7[' '];
      for (let row = 0; row < 7; row++) {
        const bits = glyph[row];
        for (let col = 0; col < 5; col++) {
          if ((bits >> (4 - col)) & 1) {
            for (let sy = 0; sy < scale; sy++) {
              for (let sx = 0; sx < scale; sx++) {
                this.blendPixel(cx + col * scale + sx, cy + row * scale + sy, rgb, 1);
              }
            }
          }
        }
      }
      cx += 6 * scale;
    }
  }

  toPngBuffer() {
    return encodeRgbPng(this.w, this.h, this.buf);
  }
}

// =========================================================
// 3. Spotify Exact 7-Layer 3-Band Waveform Painter
// =========================================================

// Exact 7-layer RGB palette from Spotify's Mix Editor (dwp-panel-section.js)
const WAVEFORM_LAYERS = [
  { rgb: [23, 55, 177], read: (l) => l }, // #1737b1 Lows (kick/bass)
  { rgb: [201, 131, 53], read: (_l, m) => m }, // #c98335 Mids (vocals/melody)
  { rgb: [240, 230, 210], read: (_l, _m, h) => h }, // #f0e6d2 Highs (hi-hats/transients)
  { rgb: [132, 75, 31], read: (l, m) => Math.min(l, m) }, // #844b1f Low ∩ Mid
  { rgb: [237, 255, 255], read: (l, _m, h) => Math.min(l, h) }, // #edffff Low ∩ High
  { rgb: [255, 237, 208], read: (_l, m, h) => Math.min(m, h) }, // #ffedd0 Mid ∩ High
  { rgb: [243, 230, 208], read: (l, m, h) => Math.min(l, m, h) }, // #f3e6d0 Low ∩ Mid ∩ High
];

function sampleThreeBand(waveform, msStart, msEnd) {
  if (!waveform?.lows?.length) return { l: 0, m: 0, h: 0 };
  const winMs = waveform.sampleWindowSizeMs || 20;
  const len = waveform.lows.length;
  const i0 = Math.max(0, Math.min(len - 1, Math.floor(msStart / winMs)));
  const i1 = Math.max(i0 + 1, Math.min(len, Math.ceil(msEnd / winMs)));
  let lMax = 0;
  let mMax = 0;
  let hMax = 0;
  let lSum = 0;
  let mSum = 0;
  let hSum = 0;
  let count = 0;
  for (let i = i0; i < i1; i++) {
    const l = waveform.lows[i] ?? 0;
    const m = waveform.mids?.[i] ?? 0;
    const h = waveform.highs?.[i] ?? 0;
    if (l > lMax) lMax = l;
    if (m > mMax) mMax = m;
    if (h > hMax) hMax = h;
    lSum += l;
    mSum += m;
    hSum += h;
    count++;
  }
  if (count === 0) return { l: 0, m: 0, h: 0 };
  // Blend peak (70%) + average (30%) so kick transients pop crisply at both overview and zoom scales
  return {
    l: lMax * 0.7 + (lSum / count) * 0.3,
    m: mMax * 0.7 + (mSum / count) * 0.3,
    h: hMax * 0.7 + (hSum / count) * 0.3,
  };
}

function paintThreeBandLane(canvas, waveform, { x0, width, yTop, height, windowStartMs, windowEndMs, maxScale = 230 }) {
  const midY = yTop + height / 2;
  const halfH = height / 2 - 4;
  const spanMs = Math.max(1, windowEndMs - windowStartMs);

  // Center baseline
  canvas.drawHLine(x0, x0 + width, midY, [55, 55, 65], 0.7);

  for (let px = 0; px < width; px++) {
    const t0 = windowStartMs + (px / width) * spanMs;
    const t1 = windowStartMs + ((px + 1) / width) * spanMs;
    if (t1 < 0) continue;
    const { l, m, h } = sampleThreeBand(waveform, Math.max(0, t0), Math.max(0, t1));
    for (const layer of WAVEFORM_LAYERS) {
      const val = layer.read(l, m, h);
      const amp = Math.min(1, val / maxScale) * halfH;
      if (amp >= 0.8) {
        canvas.drawVLine(x0 + px, midY - amp, midY + amp, layer.rgb, 1);
      }
    }
  }
}

function paintVocalStrip(canvas, lyricsLines, vocalActivity, { x0, width, yTop, height, windowStartMs, windowEndMs }) {
  const spanMs = Math.max(1, windowEndMs - windowStartMs);
  if (Array.isArray(lyricsLines) && lyricsLines.length > 0) {
    for (let i = 0; i < lyricsLines.length; i++) {
      const line = lyricsLines[i];
      const sMs = line.ms;
      const nextMs = lyricsLines[i + 1]?.ms ?? sMs + 2800;
      const eMs = Math.min(nextMs - 80, sMs + 3400);
      if (eMs < windowStartMs || sMs > windowEndMs) continue;
      const px0 = x0 + Math.max(0, ((sMs - windowStartMs) / spanMs) * width);
      const px1 = x0 + Math.min(width, ((eMs - windowStartMs) / spanMs) * width);
      if (px1 > px0) {
        canvas.fillRect(px0, yTop, Math.max(2, px1 - px0), height, [46, 213, 115], 0.85);
      }
    }
    return;
  }
  // Fallback: Spotify MetadataExtension 218 acoustic vocal activity (works on un-lyriced tracks!)
  if (!vocalActivity?.frames?.length) return;
  const cols = Math.min(width, 240);
  const colW = width / cols;
  for (let c = 0; c < cols; c++) {
    const t0 = windowStartMs + (c / cols) * spanMs;
    const t1 = windowStartMs + ((c + 1) / cols) * spanMs;
    if (t1 < 0) continue;
    const va = getVocalActivityInRange(vocalActivity, Math.max(0, t0), Math.max(0, t1));
    if (va && va.activeRatio >= 0.35) {
      canvas.fillRect(x0 + c * colW, yTop, Math.ceil(colW), height, [45, 212, 191], 0.8);
    }
  }
}

// =========================================================
// 4. Curve Overlay Painter (uses shared evaluator from dj-analyzer)
// =========================================================

function paintCurveOverlay(canvas, curveObj, { x0, width, yTop, height, rgb, neutralValue = null }) {
  if (!curveObj?.curves?.length) return;
  const pad = 6;
  const usableH = height - pad * 2;
  if (neutralValue !== null) {
    const ny = yTop + pad + (1 - neutralValue) * usableH;
    canvas.drawHLine(x0, x0 + width, ny, rgb, 0.2);
  }
  let prevX = null;
  let prevY = null;
  const steps = Math.min(width, 240);
  for (let i = 0; i <= steps; i++) {
    const normX = i / steps;
    const val = evaluateSpotifyCurve(curveObj, normX);
    if (val === null) continue;
    const px = x0 + normX * width;
    const py = yTop + pad + (1 - Math.max(0, Math.min(1, val))) * usableH;
    if (prevX !== null) {
      canvas.drawLine(prevX, prevY, px, py, rgb, 2, 0.95);
    }
    prevX = px;
    prevY = py;
  }
}

// =========================================================
// 5. Public Renderers: Track Overview & Dual-Deck Transition
// =========================================================

function extractLyricLines(raw) {
  const lines = raw?.lyrics?.lyrics?.lines || raw?.lyrics?.lines || [];
  return lines
    .map((l) => ({ ms: Number(l.startTimeMs), text: (l.words || '').trim() }))
    .filter((l) => l.text && l.text !== '♪' && Number.isFinite(l.ms));
}

export function renderTrackWaveformPng(
  raw,
  brief,
  { startMs = 0, endMs = null, width = 960, height = 250 } = {}
) {
  const durationMs =
    brief?.track?.durationMs ||
    (raw?.waveform?.lows?.length ? raw.waveform.lows.length * (raw.waveform.sampleWindowSizeMs || 20) : 180000);
  const winStart = Math.max(0, startMs);
  const winEnd = endMs && endMs > winStart ? Math.min(durationMs, endMs) : durationMs;

  const canvas = new PixelCanvas(width, height, [16, 17, 22]);
  const marginX = 24;
  const laneW = width - marginX * 2;
  const headerH = 38;
  const vocalH = 6;
  const laneY = headerH + vocalH + 6;
  const laneH = height - laneY - 38;

  // Header
  const title = `${brief?.track?.name || raw?.uri || 'TRACK'}  |  ${brief?.dj?.bpm ?? '?'} BPM  |  ${brief?.dj?.camelot ?? '?'} (${brief?.dj?.key ?? '?'})`;
  canvas.drawText(title.slice(0, 110), marginX, 10, [242, 244, 248], 1);
  canvas.drawText(
    `WINDOW ${formatMs(winStart)} - ${formatMs(winEnd)}   BLUE=LOW/KICK  ORANGE=MID/VOCAL  WHITE=HIGH  GREEN=LYRICS`,
    marginX,
    24,
    [155, 165, 180],
    1
  );

  // Waveform box
  canvas.fillRect(marginX, laneY, laneW, laneH, [24, 25, 32]);
  paintThreeBandLane(canvas, raw?.waveform, {
    x0: marginX,
    width: laneW,
    yTop: laneY,
    height: laneH,
    windowStartMs: winStart,
    windowEndMs: winEnd,
  });

  // Vocal activity strip (synced lyrics or acoustic MetadataExtension 218 fallback)
  const lyrics = extractLyricLines(raw);
  const vocalActivity = lyrics.length === 0 ? decodeVocalActivityProto(raw?.vocalActivity) : null;
  paintVocalStrip(canvas, lyrics, vocalActivity, {
    x0: marginX,
    width: laneW,
    yTop: headerH + 3,
    height: vocalH,
    windowStartMs: winStart,
    windowEndMs: winEnd,
  });

  // Downbeat grid + bar markers
  const beatGrid = extractBeatGrid(raw);
  const spanMs = Math.max(1, winEnd - winStart);
  const visibleBars = beatGrid.downbeatsMs
    .map((ms, idx) => ({ ms, bar: idx + 1 }))
    .filter((b) => b.ms >= winStart && b.ms <= winEnd);
  const barStep = Math.max(1, Math.ceil(visibleBars.length / 18));

  for (let i = 0; i < visibleBars.length; i++) {
    const b = visibleBars[i];
    const px = marginX + ((b.ms - winStart) / spanMs) * laneW;
    const isMajor = i % barStep === 0;
    canvas.drawVLine(px, laneY, laneY + laneH, [255, 255, 255], isMajor ? 0.22 : 0.07);
    if (isMajor) {
      canvas.drawText(`B${b.bar}`, px + 2, laneY + laneH + 6, [210, 215, 225], 1);
      canvas.drawText(formatMs(b.ms), px + 2, laneY + laneH + 17, [140, 148, 162], 1);
    }
  }

  // Section markers
  for (const sec of brief?.sections || []) {
    if (sec.startMs < winStart || sec.startMs > winEnd) continue;
    const px = marginX + ((sec.startMs - winStart) / spanMs) * laneW;
    canvas.drawVLine(px, laneY, laneY + laneH, [255, 210, 75], 0.45, true);
    const tag = sec.tags?.find((t) => ['drop_peak', 'drum_break', 'breakdown', 'outro', 'intro'].includes(t));
    if (tag) {
      canvas.drawText(tag.toUpperCase(), px + 3, laneY + 4, [255, 222, 110], 1);
    }
  }

  return canvas.toPngBuffer();
}

export function renderTransitionWaveformPng(
  rawA,
  rawB,
  briefA,
  briefB,
  recipe,
  resolvedCurves = {},
  { width = 960, height = 430, leadBars = 2 } = {}
) {
  const overlap = recipe?.overlap || {};
  const startAMs = overlap.startAMs ?? 0;
  const startBMs = overlap.startBMs ?? 0;
  const durationMs = Math.max(1000, overlap.durationMs ?? 8000);
  const durationBars = overlap.durationBars ?? 4;
  const speedB = overlap.speedB && overlap.speedB > 0 ? overlap.speedB : 1;

  const barMsA = durationBars > 0 ? durationMs / durationBars : 2000;
  const padMsA = Math.round(leadBars * barMsA);
  const totalViewMsA = durationMs + padMsA * 2;
  const viewStartA = startAMs - padMsA;
  const viewEndA = startAMs + durationMs + padMsA;

  // Map Track B timeline through speedB so beats align 1:1 vertically with Track A!
  // At view position tA (ms), Track B position is startBMs + (tA - startAMs) * speedB
  const viewStartB = startBMs - padMsA * speedB;
  const viewEndB = startBMs + (durationMs + padMsA) * speedB;

  const canvas = new PixelCanvas(width, height, [15, 16, 21]);
  const marginX = 24;
  const laneW = width - marginX * 2;
  const overlapX0 = marginX + (padMsA / totalViewMsA) * laneW;
  const overlapW = (durationMs / totalViewMsA) * laneW;

  // Header
  const nameA = briefA?.track?.name || rawA?.uri || 'TRACK A';
  const nameB = briefB?.track?.name || rawB?.uri || 'TRACK B';
  canvas.drawText(
    `A: ${nameA} (${briefA?.dj?.bpm ?? '?'} BPM ${briefA?.dj?.camelot ?? ''})  ->  B: ${nameB} (${briefB?.dj?.bpm ?? '?'} BPM ${briefB?.dj?.camelot ?? ''})`,
    marginX,
    9,
    [245, 246, 250],
    1
  );
  canvas.drawText(
    `OVERLAP ${durationBars} BARS (${(durationMs / 1000).toFixed(1)}S) | A@${formatMs(startAMs)} -> B@${formatMs(startBMs)} | SPEEDB=${speedB.toFixed(4)} | CYAN=VOL GOLD=EQ-LOW PINK=FILTER`,
    marginX,
    22,
    [155, 168, 185],
    1
  );

  // Geometry
  const laneAY = 46;
  const laneH = 142;
  const stripY = laneAY + laneH + 10;
  const stripH = 26;
  const laneBY = stripY + stripH + 12;

  // Highlight active overlap box across both decks
  canvas.fillRect(marginX, laneAY, laneW, laneH, [22, 23, 30]);
  canvas.fillRect(marginX, laneBY, laneW, laneH, [22, 23, 30]);
  canvas.fillRect(overlapX0, laneAY, overlapW, laneH, [34, 36, 48], 0.85);
  canvas.fillRect(overlapX0, laneBY, overlapW, laneH, [34, 36, 48], 0.85);

  // Paint 3-band waveforms
  paintThreeBandLane(canvas, rawA?.waveform, {
    x0: marginX,
    width: laneW,
    yTop: laneAY,
    height: laneH,
    windowStartMs: viewStartA,
    windowEndMs: viewEndA,
  });
  paintThreeBandLane(canvas, rawB?.waveform, {
    x0: marginX,
    width: laneW,
    yTop: laneBY,
    height: laneH,
    windowStartMs: viewStartB,
    windowEndMs: viewEndB,
  });

  // Vocal activity strips (synced lyrics or acoustic MetadataExtension 218 fallback)
  const lyricsA = extractLyricLines(rawA);
  const lyricsB = extractLyricLines(rawB);
  const vocalActA = lyricsA.length === 0 ? decodeVocalActivityProto(rawA?.vocalActivity) : null;
  const vocalActB = lyricsB.length === 0 ? decodeVocalActivityProto(rawB?.vocalActivity) : null;
  paintVocalStrip(canvas, lyricsA, vocalActA, {
    x0: marginX,
    width: laneW,
    yTop: laneAY - 7,
    height: 5,
    windowStartMs: viewStartA,
    windowEndMs: viewEndA,
  });
  paintVocalStrip(canvas, lyricsB, vocalActB, {
    x0: marginX,
    width: laneW,
    yTop: laneBY + laneH + 2,
    height: 5,
    windowStartMs: viewStartB,
    windowEndMs: viewEndB,
  });

  // Beat grid vertical lines (aligned to Track A beats & downbeats)
  const gridA = extractBeatGrid(rawA);
  for (const ms of gridA.beatsMs) {
    if (ms < viewStartA || ms > viewEndA) continue;
    const px = marginX + ((ms - viewStartA) / totalViewMsA) * laneW;
    canvas.drawVLine(px, laneAY, laneAY + laneH, [255, 255, 255], 0.08);
    canvas.drawVLine(px, laneBY, laneBY + laneH, [255, 255, 255], 0.08);
    canvas.drawVLine(px, stripY + 9, stripY + 15, [190, 195, 210], 0.45);
  }
  for (let i = 0; i < gridA.downbeatsMs.length; i++) {
    const ms = gridA.downbeatsMs[i];
    if (ms < viewStartA || ms > viewEndA) continue;
    const px = marginX + ((ms - viewStartA) / totalViewMsA) * laneW;
    canvas.drawVLine(px, laneAY, laneAY + laneH, [255, 255, 255], 0.24);
    canvas.drawVLine(px, laneBY, laneBY + laneH, [255, 255, 255], 0.24);
    canvas.drawVLine(px, stripY + 4, stripY + 19, [255, 224, 102], 0.9);
  }

  // Overlap boundary lines
  canvas.drawVLine(overlapX0, laneAY, laneBY + laneH, [120, 220, 255], 0.85);
  canvas.drawVLine(overlapX0 + overlapW, laneAY, laneBY + laneH, [120, 220, 255], 0.85);

  // Overlay Volume (Cyan), EQ Low (Gold), Filter Cutoff (Pink) curves inside overlap box
  const preset = recipe?.preset || {};
  const volOut = preset.volumeOutCurveOverride || resolvedCurves.volumeOut;
  const volIn = preset.volumeInCurveOverride || resolvedCurves.volumeIn;
  const eqOutLow = preset.eqOutCurveOverrides?.low || resolvedCurves.eqOutLow;
  const eqInLow = preset.eqInCurveOverrides?.low || resolvedCurves.eqInLow;
  const filterDisabled = preset.filterFxStyleOverride?.id === 0;
  const fltOut = preset.filterOutCurveOverrides?.cutoff || (filterDisabled ? null : resolvedCurves.filterOutCutoff);
  const fltIn = preset.filterInCurveOverrides?.cutoff || (filterDisabled ? null : resolvedCurves.filterInCutoff);

  paintCurveOverlay(canvas, volOut, { x0: overlapX0, width: overlapW, yTop: laneAY, height: laneH, rgb: [56, 189, 248] });
  paintCurveOverlay(canvas, eqOutLow, { x0: overlapX0, width: overlapW, yTop: laneAY, height: laneH, rgb: [245, 195, 68], neutralValue: 0.5 });
  paintCurveOverlay(canvas, fltOut, { x0: overlapX0, width: overlapW, yTop: laneAY, height: laneH, rgb: [236, 72, 153], neutralValue: 0.5 });

  paintCurveOverlay(canvas, volIn, { x0: overlapX0, width: overlapW, yTop: laneBY, height: laneH, rgb: [56, 189, 248] });
  paintCurveOverlay(canvas, eqInLow, { x0: overlapX0, width: overlapW, yTop: laneBY, height: laneH, rgb: [245, 195, 68], neutralValue: 0.5 });
  paintCurveOverlay(canvas, fltIn, { x0: overlapX0, width: overlapW, yTop: laneBY, height: laneH, rgb: [236, 72, 153], neutralValue: 0.5 });

  // Center diagnostic strip: detect Drum Holes (effective low-end dead on both decks) & Vocal Clashes
  let drumHoleSamples = 0;
  let vocalClashSamples = 0;
  const diagSlices = 64;
  for (let i = 0; i < diagSlices; i++) {
    const normX = (i + 0.5) / diagSlices;
    const tA0 = startAMs + (i / diagSlices) * durationMs;
    const tA1 = startAMs + ((i + 1) / diagSlices) * durationMs;
    const tB0 = startBMs + (i / diagSlices) * durationMs * speedB;
    const tB1 = startBMs + ((i + 1) / diagSlices) * durationMs * speedB;

    const wfA = sampleThreeBand(rawA?.waveform, tA0, tA1);
    const wfB = sampleThreeBand(rawB?.waveform, tB0, tB1);

    const vOut = volOut ? evaluateSpotifyCurve(volOut, normX) ?? 1 : 1 - normX;
    const vIn = volIn ? evaluateSpotifyCurve(volIn, normX) ?? 1 : normX;
    // EQ unity is ~0.5, 0 = kill -> normalize low-end pass factor to [0, 1]
    const eqA = eqOutLow ? Math.min(1, (evaluateSpotifyCurve(eqOutLow, normX) ?? 0.5) / 0.5) : 1;
    const eqB = eqInLow ? Math.min(1, (evaluateSpotifyCurve(eqInLow, normX) ?? 0.5) / 0.5) : 1;

    const effLowA = wfA.l * vOut * eqA;
    const effLowB = wfB.l * vIn * eqB;
    const sx = overlapX0 + (i / diagSlices) * overlapW;
    const sw = Math.ceil(overlapW / diagSlices);

    if (effLowA + effLowB < 32) {
      drumHoleSamples++;
      canvas.fillRect(sx, stripY + 19, sw, 6, [239, 68, 68], 0.9); // Red: low-end / drum hole!
    }

    const vocA =
      lyricsA.length > 0
        ? lyricsA.some((l) => l.ms >= tA0 - 1500 && l.ms <= tA1 + 200)
        : Boolean(vocalActA && getVocalActivityInRange(vocalActA, tA0, tA1)?.activeRatio >= 0.35);
    const vocB =
      lyricsB.length > 0
        ? lyricsB.some((l) => l.ms >= tB0 - 1500 && l.ms <= tB1 + 200)
        : Boolean(vocalActB && getVocalActivityInRange(vocalActB, tB0, tB1)?.activeRatio >= 0.35);
    if (vocA && vocB) {
      vocalClashSamples++;
      canvas.fillRect(sx, stripY, sw, 5, [251, 146, 60], 0.85); // Amber: vocal clash!
    }
  }

  // Footer diagnostics & bar labels
  const drumHolePct = Math.round((drumHoleSamples / diagSlices) * 100);
  const vocalClashPct = Math.round((vocalClashSamples / diagSlices) * 100);
  canvas.drawText(
    `A: ${formatMs(viewStartA)} -> [MIX ${formatMs(startAMs)} - ${formatMs(startAMs + durationMs)}] -> ${formatMs(viewEndA)}`,
    marginX,
    height - 28,
    [185, 195, 210],
    1
  );
  canvas.drawText(
    `B: ${formatMs(Math.max(0, viewStartB))} -> [MIX ${formatMs(startBMs)} - ${formatMs(startBMs + durationMs * speedB)}]   |   DRUM-HOLE: ${drumHolePct}%   VOCAL-CLASH: ${vocalClashPct}%`,
    marginX,
    height - 15,
    drumHolePct > 25 ? [255, 120, 120] : [135, 225, 165],
    1
  );

  const warnings = [];
  if (startBMs < 500 && (overlap.isBeatmatched !== false || Math.abs(speedB - 1) > 0.001)) {
    warnings.push(
      `startBMs (${Math.round(startBMs)}ms) is below Spotify's 500ms pre-roll safety margin; shift startAMs and startBMs forward by >=1 bar to avoid intermittent Track A drop on Spotify Desktop.`
    );
  }

  return {
    pngBuffer: canvas.toPngBuffer(),
    diagnostics: {
      drumHolePercent: drumHolePct,
      vocalClashPercent: vocalClashPct,
      viewWindowA: { startMs: Math.round(viewStartA), endMs: Math.round(viewEndA) },
      viewWindowB: { startMs: Math.round(Math.max(0, viewStartB)), endMs: Math.round(viewEndB) },
      ...(warnings.length ? { warnings } : {}),
    },
  };
}
