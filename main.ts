// news-image-20261205 — "The Global Ledger", Saturday 5 December 2026.
//
// This program DRAWS the whole front page from code and writes it as
// entry.png: a masthead naming the day, and four flat editorial
// illustrations, each with a caption, covering the day's four biggest
// stories as reported on 5 December 2026. No network, no dependencies,
// no image files: the pixels come from the drawing routines below, and
// the PNG bytes come from the encoder at the bottom of this file, so
// every run writes identical bytes.
//
// Stories (all first reported on 5 December 2026):
//   HORMUZ   — a US F-16 goes down near the Strait of Hormuz; the pilot
//              ejects and is rescued at sea; Iran claims it was shot down.
//   REKO DIQ — Balochistan militants storm the Reko Diq mine in Pakistan
//              and take more than 20 workers hostage, several killed.
//   FUJIAN   — a truck fire in a highway tunnel in Fujian, China, kills
//              26 people on Friday evening.
//   KYIV     — a Russian attack on Kyiv on Friday evening kills two.
// Also today (ticker): Trump names Mike Waltz press secretary; John
// Bolton jailed for six months; Lagarde to lead the World Economic
// Forum; OECD sees 3.2% growth; gold at $3,783 an ounce.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

// ---------------------------------------------------------------- canvas

const W = 1024;
const H = 1024;

// RGBA pixel buffer, row-major.
const px = new Uint8Array(W * H * 4);

type RGB = [number, number, number];

function setPixel(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
  px[i + 3] = 255;
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w));
  const y1 = Math.min(H, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) setPixel(xx, yy, c);
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  const rr = Math.max(0, Math.floor(r));
  for (let dy = -rr; dy <= rr; dy++) {
    const dx = Math.floor(Math.sqrt(Math.max(0, rr * rr - dy * dy)));
    for (let xx = cx - dx; xx <= cx + dx; xx++) setPixel(xx, cy + dy, c);
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  const rxi = Math.max(1, Math.floor(rx));
  const ryi = Math.max(1, Math.floor(ry));
  for (let dy = -ryi; dy <= ryi; dy++) {
    const t = 1 - (dy * dy) / (ryi * ryi);
    const dx = Math.floor(rxi * Math.sqrt(Math.max(0, t)));
    for (let xx = cx - dx; xx <= cx + dx; xx++) setPixel(xx, cy + dy, c);
  }
}

// Filled polygon, scanline fill. Points are [x, y] pairs.
function polygon(points: Array<[number, number]>, c: RGB): void {
  let minY = H;
  let maxY = 0;
  for (const [, y] of points) {
    minY = Math.min(minY, Math.floor(y));
    maxY = Math.max(maxY, Math.ceil(y));
  }
  for (let y = Math.max(0, minY); y < Math.min(H, maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      if (y0 === y1) continue;
      // Half-open edge rule so shared vertices are not double counted.
      if ((y >= Math.min(y0, y1) && y < Math.max(y0, y1))) {
        xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k]));
      const xb = Math.min(W - 1, Math.floor(xs[k + 1]));
      for (let x = xa; x <= xb; x++) setPixel(x, y, c);
    }
  }
}

// Thick straight line, drawn as a chain of filled circles.
function thickLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  const r = Math.max(1, Math.floor(w / 2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), r, c);
  }
}

// A star burst (explosion flash): alternating outer/inner points.
function starBurst(cx: number, cy: number, rOuter: number, rInner: number, points: number, c: RGB): void {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = (i * Math.PI) / points - Math.PI / 2;
    pts.push([Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a))]);
  }
  polygon(pts, c);
}

// Horizontal band fill (a cheap flat "gradient" of solid stripes).
function bands(x: number, y: number, w: number, h: number, colors: RGB[]): void {
  const n = colors.length;
  for (let i = 0; i < n; i++) {
    const y0 = y + Math.floor((i * h) / n);
    const y1 = y + Math.floor(((i + 1) * h) / n);
    fillRect(x, y0, w, y1 - y0, colors[i]);
  }
}

// ------------------------------------------------------------------ font
//
// A 5x7 pixel font, drawn from '#' cells. Only capitals, digits and the
// punctuation the page needs are defined; every word on the page is set
// in capitals, which also keeps headlines legible at small sizes.

const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "01100", "00100", "01000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  ";": ["00000", "01100", "01100", "00000", "01100", "00100", "01000"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  $: ["00100", "01111", "10100", "01110", "00101", "11110", "00100"],
  "*": ["00000", "10101", "01110", "11111", "01110", "10101", "00000"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  '"': ["01010", "01010", "01010", "00000", "00000", "00000", "00000"],
  "\u2022": ["00000", "00000", "01110", "01110", "01110", "00000", "00000"],
};

const GLYPH_W = 5;
const GLYPH_H = 7;

// Width in pixels of a string at a given scale (one blank column between glyphs).
function textWidth(s: string, scale: number): number {
  if (s.length === 0) return 0;
  return s.length * (GLYPH_W + 1) * scale - scale;
}

function drawText(s: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = Math.round(x);
  const cy = Math.round(y);
  for (const ch of s) {
    const glyph = FONT[ch];
    if (glyph) {
      for (let row = 0; row < GLYPH_H; row++) {
        for (let col = 0; col < GLYPH_W; col++) {
          if (glyph[row][col] === "1") {
            fillRect(cx + col * scale, cy + row * scale, scale, scale, c);
          }
        }
      }
    }
    cx += (GLYPH_W + 1) * scale;
  }
}

function drawTextCentered(s: string, cx: number, y: number, scale: number, c: RGB): void {
  drawText(s, cx - Math.floor(textWidth(s, scale) / 2), y, scale, c);
}

// Split a string into lines of at most maxChars characters, on word breaks.
function wrapLines(s: string, maxChars: number): string[] {
  const words = s.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur === "" ? w : cur + " " + w;
    if (next.length <= maxChars) {
      cur = next;
    } else {
      if (cur !== "") lines.push(cur);
      cur = w;
    }
  }
  if (cur !== "") lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------- palette

const PAPER: RGB = [246, 241, 231];
const INK: RGB = [29, 43, 69];
const NAVY: RGB = [31, 42, 68];
const NAVY_DARK: RGB = [22, 35, 58];
const WHITE: RGB = [246, 241, 231];
const RED: RGB = [179, 55, 47];
const GOLD: RGB = [217, 164, 65];

// ------------------------------------------------------------- panel art
//
// Each panel draws into a box (x, y, w, h) that holds the illustration
// only; the caption bar is drawn over its bottom edge by drawPanel().
// All shapes are flat editorial silhouettes — symbolic, no real person
// is depicted anywhere on the page.

function drawHormuz(x: number, y: number, w: number, h: number): void {
  // Dusk over the Strait of Hormuz: a grey F-16 diving toward the sea,
  // its pilot under a parachute, an orange rescue boat racing in.
  const skyH = Math.floor(h * 0.6);
  bands(x, y, w, skyH, [
    [38, 52, 84],
    [30, 44, 72],
    [24, 36, 60],
  ]);
  fillRect(x, y + skyH, w, h - skyH, [20, 34, 56]);
  // Horizon glow.
  fillRect(x, y + skyH - 3, w, 3, [70, 96, 128]);
  // Stars (fixed positions, no randomness).
  const stars: Array<[number, number]> = [
    [0.06, 0.08], [0.18, 0.05], [0.3, 0.12], [0.46, 0.06], [0.6, 0.1],
    [0.72, 0.05], [0.88, 0.09], [0.94, 0.2], [0.1, 0.26], [0.52, 0.22],
    [0.66, 0.28], [0.36, 0.3], [0.84, 0.3], [0.24, 0.18],
  ];
  for (const [fx, fy] of stars) {
    fillRect(x + Math.floor(fx * w), y + Math.floor(fy * h), 3, 3, [220, 228, 240]);
  }
  // Low sun on the horizon.
  fillCircle(x + Math.floor(w * 0.14), y + skyH - 8, 18, [240, 138, 36]);
  fillCircle(x + Math.floor(w * 0.14), y + skyH - 8, 12, [247, 201, 72]);
  // F-16 diving nose-down to the right, grey silhouette.
  const jx = x + Math.floor(w * 0.3);
  const jy = y + Math.floor(h * 0.22);
  polygon(
    [
      [jx, jy + 6], [jx + 118, jy - 22], [jx + 138, jy - 16],
      [jx + 118, jy - 6], [jx + 60, jy + 12], [jx + 44, jy + 30],
      [jx + 30, jy + 28], [jx + 38, jy + 12],
    ],
    [150, 156, 164],
  );
  // Swept wing and tail fin.
  polygon(
    [[jx + 66, jy - 4], [jx + 78, jy - 32], [jx + 92, jy - 30], [jx + 86, jy - 2]],
    [128, 134, 144],
  );
  polygon(
    [[jx + 118, jy - 14], [jx + 134, jy - 34], [jx + 142, jy - 30], [jx + 128, jy - 8]],
    [128, 134, 144],
  );
  // Afterburner flame at the tail.
  starBurst(jx - 4, jy + 8, 16, 7, 6, [240, 138, 36]);
  fillCircle(jx - 4, jy + 8, 5, [247, 201, 72]);
  // Smoke trail behind the jet.
  fillCircle(jx - 26, jy + 16, 7, [190, 196, 204]);
  fillCircle(jx - 44, jy + 22, 9, [170, 178, 188]);
  fillCircle(jx - 64, jy + 28, 11, [150, 158, 170]);
  // Parachute canopy with the pilot below, drifting down on the right.
  const px0 = x + Math.floor(w * 0.78);
  const py0 = y + Math.floor(h * 0.3);
  fillEllipse(px0, py0, 30, 16, [232, 84, 48]);
  fillEllipse(px0 - 12, py0 + 4, 12, 8, [246, 241, 231]);
  fillEllipse(px0 + 12, py0 + 4, 12, 8, [246, 241, 231]);
  thickLine(px0 - 24, py0 + 8, px0 - 4, py0 + 34, 2, [246, 241, 231]);
  thickLine(px0 + 24, py0 + 8, px0 + 4, py0 + 34, 2, [246, 241, 231]);
  thickLine(px0, py0 + 12, px0, py0 + 34, 2, [246, 241, 231]);
  fillCircle(px0, py0 + 40, 6, [43, 43, 51]);
  fillRect(px0 - 6, py0 + 44, 12, 16, [43, 43, 51]);
  // Rescue boat on the sea, heading for the pilot.
  const bx = x + Math.floor(w * 0.58);
  const by = y + skyH + Math.floor((h - skyH) * 0.42);
  fillRect(bx, by, 92, 14, [232, 84, 48]);
  polygon(
    [
      [bx, by + 14],
      [bx + 92, by + 14],
      [bx + 84, by + 26],
      [bx + 8, by + 26],
    ],
    [196, 60, 36],
  );
  fillRect(bx + 30, by - 16, 26, 16, [246, 241, 231]);
  fillRect(bx + 34, by - 12, 8, 8, [31, 42, 68]);
  fillRect(bx + 46, by - 12, 8, 8, [31, 42, 68]);
  thickLine(bx + 42, by - 16, bx + 42, by - 28, 2, [246, 241, 231]);
  fillCircle(bx + 42, by - 30, 3, [240, 138, 36]);
  // Wake and waves.
  for (let i = 0; i < 5; i++) {
    fillRect(bx - 8 - i * 18, by + 18 + (i % 2) * 4, 16, 2, [90, 120, 150]);
  }
  for (let i = 0; i < 6; i++) {
    const wyy = y + skyH + 22 + i * 12;
    fillRect(x + 14 + (i % 2) * 30, wyy, 46, 2, [70, 96, 128]);
  }
}

function drawRekoDiq(x: number, y: number, w: number, h: number): void {
  // Desert morning at the Reko Diq mine in Balochistan: ochre mountains,
  // the mine headframe tower, low buildings, a fence.
  bands(x, y, w, h, [
    [214, 196, 160],
    [226, 208, 172],
    [232, 214, 184],
    [226, 202, 158],
  ]);
  // Sun.
  fillCircle(x + Math.floor(w * 0.86), y + Math.floor(h * 0.14), 22, [242, 184, 75]);
  fillCircle(x + Math.floor(w * 0.86), y + Math.floor(h * 0.14), 15, [247, 201, 72]);
  // Mountains.
  const base = y + Math.floor(h * 0.58);
  polygon(
    [
      [x, base],
      [x + Math.floor(w * 0.18), y + Math.floor(h * 0.28)],
      [x + Math.floor(w * 0.36), base],
    ],
    [168, 132, 92],
  );
  polygon(
    [
      [x + Math.floor(w * 0.28), base],
      [x + Math.floor(w * 0.5), y + Math.floor(h * 0.2)],
      [x + Math.floor(w * 0.72), base],
    ],
    [148, 112, 76],
  );
  polygon(
    [
      [x + Math.floor(w * 0.62), base],
      [x + Math.floor(w * 0.84), y + Math.floor(h * 0.32)],
      [x + w, base],
    ],
    [168, 132, 92],
  );
  // Ground (painted before the truck and fence, so they sit on it).
  fillRect(x, base, w, h - Math.floor(h * 0.58), [196, 168, 122]);
  // Mine headframe tower, centre-left.
  const tx = x + Math.floor(w * 0.24);
  const ty = base - Math.floor(h * 0.3);
  thickLine(tx, base, tx + 26, ty, 5, [74, 62, 50]);
  thickLine(tx + 52, base, tx + 26, ty, 5, [74, 62, 50]);
  thickLine(tx + 6, base - 22, tx + 46, base - 22, 4, [74, 62, 50]);
  thickLine(tx + 12, base - 46, tx + 40, base - 46, 4, [74, 62, 50]);
  fillRect(tx + 14, ty - 12, 24, 12, [74, 62, 50]);
  // Pulley wheel on top.
  fillCircle(tx + 26, ty - 14, 7, [52, 44, 36]);
  fillCircle(tx + 26, ty - 14, 3, [217, 164, 65]);
  // Cable down the shaft.
  thickLine(tx + 26, ty - 8, tx + 26, base, 2, [52, 44, 36]);
  // Low mine buildings.
  fillRect(x + Math.floor(w * 0.52), base - 34, 74, 34, [120, 100, 74]);
  fillRect(x + Math.floor(w * 0.52), base - 40, 74, 6, [96, 80, 58]);
  fillRect(x + Math.floor(w * 0.52) + 10, base - 22, 12, 12, [52, 44, 36]);
  fillRect(x + Math.floor(w * 0.52) + 30, base - 22, 12, 12, [52, 44, 36]);
  fillRect(x + Math.floor(w * 0.52) + 50, base - 22, 12, 12, [52, 44, 36]);
  fillRect(x + Math.floor(w * 0.72), base - 24, 56, 24, [140, 118, 88]);
  fillRect(x + Math.floor(w * 0.72), base - 29, 56, 5, [96, 80, 58]);
  // A truck parked by the buildings.
  const kx = x + Math.floor(w * 0.58);
  const ky = base + 16;
  fillRect(kx, ky - 18, 64, 18, [96, 80, 58]);
  fillRect(kx + 64, ky - 12, 22, 12, [74, 62, 50]);
  fillRect(kx + 70, ky - 10, 10, 6, [190, 200, 210]);
  fillCircle(kx + 14, ky + 2, 6, [43, 43, 51]);
  fillCircle(kx + 46, ky + 2, 6, [43, 43, 51]);
  fillCircle(kx + 76, ky + 2, 6, [43, 43, 51]);
  // Fence across the foreground with a warning sign.
  const fy = y + h - 34;
  fillRect(x, fy, w, 3, [74, 62, 50]);
  for (let i = 0; i < 9; i++) {
    fillRect(x + 12 + i * 52, fy - 22, 4, 25, [74, 62, 50]);
  }
  fillRect(x + Math.floor(w * 0.42), fy - 30, 112, 30, [246, 241, 231]);
  fillRect(x + Math.floor(w * 0.42), fy - 30, 112, 3, [179, 55, 47]);
  drawText("NO ENTRY", x + Math.floor(w * 0.42) + 10, fy - 24, 2, [179, 55, 47]);
}

function drawFujian(x: number, y: number, w: number, h: number): void {
  // Night in the Fujian mountains: a highway tunnel mouth in the rock,
  // flames and black smoke pouring out, a truck stopped at the entrance.
  bands(x, y, w, h, [
    [30, 40, 62],
    [38, 48, 70],
    [48, 58, 80],
  ]);
  // Stars (fixed positions, no randomness).
  const stars: Array<[number, number]> = [
    [0.08, 0.07], [0.2, 0.12], [0.36, 0.06], [0.5, 0.1], [0.64, 0.05],
    [0.78, 0.09], [0.9, 0.06], [0.14, 0.2], [0.58, 0.18], [0.86, 0.2],
  ];
  for (const [fx, fy] of stars) {
    fillRect(x + Math.floor(fx * w), y + Math.floor(fy * h), 3, 3, [220, 228, 240]);
  }
  // Mountain mass.
  const base = y + Math.floor(h * 0.72);
  polygon(
    [
      [x, base],
      [x + Math.floor(w * 0.22), y + Math.floor(h * 0.18)],
      [x + Math.floor(w * 0.5), y + Math.floor(h * 0.08)],
      [x + Math.floor(w * 0.78), y + Math.floor(h * 0.2)],
      [x + w, base],
    ],
    [52, 62, 82],
  );
  polygon(
    [
      [x, base],
      [x + Math.floor(w * 0.3), y + Math.floor(h * 0.34)],
      [x + Math.floor(w * 0.55), base],
    ],
    [40, 50, 68],
  );
  // Tunnel mouth: stone arch, black opening, flames inside.
  const tx = x + Math.floor(w * 0.5);
  const ty = base - 6;
  fillEllipse(tx, ty - 30, 96, 74, [110, 104, 92]);
  fillEllipse(tx, ty - 30, 78, 58, [18, 16, 14]);
  // Flames licking out of the tunnel.
  starBurst(tx - 20, ty - 34, 30, 12, 7, [240, 138, 36]);
  starBurst(tx + 18, ty - 28, 24, 10, 7, [240, 138, 36]);
  starBurst(tx, ty - 44, 26, 11, 7, [247, 201, 72]);
  fillCircle(tx - 14, ty - 30, 9, [247, 201, 72]);
  fillCircle(tx + 12, ty - 26, 8, [255, 236, 160]);
  // Smoke rising above the arch.
  fillCircle(tx - 30, ty - 108, 16, [70, 70, 78]);
  fillCircle(tx - 6, ty - 122, 20, [82, 82, 90]);
  fillCircle(tx + 22, ty - 110, 15, [70, 70, 78]);
  fillCircle(tx + 4, ty - 138, 13, [94, 94, 102]);
  // Road leading into the tunnel.
  polygon(
    [
      [x + Math.floor(w * 0.38), y + h],
      [tx - 52, ty + 6],
      [tx + 52, ty + 6],
      [x + Math.floor(w * 0.62), y + h],
    ],
    [96, 96, 98],
  );
  for (let i = 0; i < 4; i++) {
    fillRect(tx - 5, ty + 14 + i * 12, 10, 6, [246, 241, 231]);
  }
  // A truck stopped short of the tunnel, headlights on.
  const kx = x + Math.floor(w * 0.06);
  const ky = y + h - 52;
  fillRect(kx, ky - 30, 96, 30, [122, 74, 43]);
  fillRect(kx + 96, ky - 22, 34, 22, [90, 107, 122]);
  fillRect(kx + 104, ky - 18, 16, 10, [190, 200, 210]);
  fillCircle(kx + 20, ky + 2, 8, [43, 43, 51]);
  fillCircle(kx + 70, ky + 2, 8, [43, 43, 51]);
  fillCircle(kx + 116, ky + 2, 8, [43, 43, 51]);
  // Headlight beams toward the tunnel.
  polygon(
    [
      [kx + 130, ky - 16],
      [kx + 190, ky - 26],
      [kx + 190, ky + 2],
      [kx + 130, ky - 6],
    ],
    [247, 201, 72],
  );
  // Warning triangle on the road.
  polygon(
    [
      [x + Math.floor(w * 0.78), ky + 8],
      [x + Math.floor(w * 0.78) + 16, ky - 18],
      [x + Math.floor(w * 0.78) + 32, ky + 8],
    ],
    [240, 138, 36],
  );
  fillRect(x + Math.floor(w * 0.78) + 14, ky - 10, 4, 10, [18, 16, 14]);
}

function drawKyiv(x: number, y: number, w: number, h: number): void {
  // Night in Kyiv: the skyline under attack, two explosions over the
  // rooftops, searchlights sweeping the dark sky.
  const skyH = Math.floor(h * 0.62);
  bands(x, y, w, skyH, [
    [24, 32, 56],
    [20, 28, 48],
    [16, 24, 42],
  ]);
  // Stars (fixed positions, no randomness).
  const stars: Array<[number, number]> = [
    [0.07, 0.08], [0.2, 0.05], [0.34, 0.11], [0.48, 0.06], [0.62, 0.1],
    [0.76, 0.05], [0.9, 0.09], [0.12, 0.22], [0.44, 0.2], [0.7, 0.24],
    [0.86, 0.24], [0.28, 0.28],
  ];
  for (const [fx, fy] of stars) {
    fillRect(x + Math.floor(fx * w), y + Math.floor(fy * h), 3, 3, [220, 228, 240]);
  }
  // Searchlight beams from the rooftops.
  polygon(
    [
      [x + Math.floor(w * 0.2), y + skyH],
      [x + Math.floor(w * 0.42), y + Math.floor(h * 0.1)],
      [x + Math.floor(w * 0.48), y + Math.floor(h * 0.1)],
      [x + Math.floor(w * 0.26), y + skyH],
    ],
    [90, 100, 120],
  );
  polygon(
    [
      [x + Math.floor(w * 0.72), y + skyH],
      [x + Math.floor(w * 0.56), y + Math.floor(h * 0.08)],
      [x + Math.floor(w * 0.62), y + Math.floor(h * 0.08)],
      [x + Math.floor(w * 0.78), y + skyH],
    ],
    [90, 100, 120],
  );
  // Skyline: dark towers with lit windows.
  const base = y + skyH;
  const towers: Array<[number, number, number]> = [
    [0.02, 0.12, 0.3], [0.16, 0.1, 0.22], [0.28, 0.14, 0.36],
    [0.44, 0.1, 0.26], [0.56, 0.16, 0.4], [0.74, 0.11, 0.28],
    [0.87, 0.12, 0.32],
  ];
  for (const [fx, fw, fh] of towers) {
    const txp = x + Math.floor(fx * w);
    const tw = Math.floor(fw * w);
    const th = Math.floor(fh * h);
    fillRect(txp, base - th, tw, th, [28, 34, 50]);
    // Lit windows.
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if ((r + c) % 2 === 0) {
          fillRect(txp + 6 + c * 14, base - th + 8 + r * 16, 6, 8, [247, 201, 72]);
        }
      }
    }
  }
  // A church dome and spire among the towers.
  const cx = x + Math.floor(w * 0.5);
  fillRect(cx - 22, base - 42, 44, 42, [38, 46, 66]);
  fillEllipse(cx, base - 42, 18, 13, [217, 164, 65]);
  fillRect(cx - 2, base - 68, 4, 14, [217, 164, 65]);
  fillCircle(cx, base - 70, 3, [217, 164, 65]);
  // Explosions over the city, in front of the skyline.
  const ex = x + Math.floor(w * 0.36);
  const ey = y + Math.floor(h * 0.4);
  starBurst(ex, ey, 36, 15, 8, [240, 138, 36]);
  starBurst(ex, ey, 22, 9, 8, [247, 201, 72]);
  fillCircle(ex, ey, 9, [255, 236, 160]);
  const ex2 = x + Math.floor(w * 0.68);
  const ey2 = y + Math.floor(h * 0.32);
  starBurst(ex2, ey2, 24, 10, 7, [240, 138, 36]);
  fillCircle(ex2, ey2, 7, [247, 201, 72]);
  // Smoke columns under the bursts.
  fillCircle(ex - 8, ey + 30, 12, [70, 70, 78]);
  fillCircle(ex + 6, ey + 44, 14, [82, 82, 90]);
  fillCircle(ex2 - 4, ey2 + 26, 10, [70, 70, 78]);
  // Street level: road and a tram.
  fillRect(x, y + h - 20, w, 20, [58, 58, 62]);
  fillRect(x, y + h - 22, w, 2, [120, 120, 124]);
  const kx = x + Math.floor(w * 0.12);
  const ky = y + h - 34;
  fillRect(kx, ky - 16, 92, 16, [90, 107, 122]);
  fillRect(kx + 92, ky - 16, 20, 16, [90, 107, 122]);
  for (let i = 0; i < 4; i++) {
    fillRect(kx + 8 + i * 20, ky - 12, 12, 8, [247, 201, 72]);
  }
}

// A panel: illustration on top, dark caption bar with two lines below.
function drawPanel(
  x: number, y: number, w: number, h: number,
  art: (x: number, y: number, w: number, h: number) => void,
  line1: string, line2: string,
): void {
  const captionH = 66;
  art(x, y, w, h - captionH);
  fillRect(x, y + h - captionH, w, captionH, NAVY);
  fillRect(x, y + h - captionH, w, 3, RED);
  drawText(line1, x + 12, y + h - captionH + 10, 3, WHITE);
  drawText(line2, x + 12, y + h - captionH + 38, 3, WHITE);
  // Thin border around the whole panel.
  fillRect(x, y, w, 2, INK);
  fillRect(x, y + h - 2, w, 2, INK);
  fillRect(x, y, 2, h, INK);
  fillRect(x + w - 2, y, 2, h, INK);
}

// ------------------------------------------------------------------- page

function drawPage(): void {
  fillRect(0, 0, W, H, PAPER);

  // Masthead.
  drawTextCentered("THE GLOBAL LEDGER", Math.floor(W / 2), 26, 8, INK);
  drawTextCentered("SATURDAY 5 DECEMBER 2026", Math.floor(W / 2), 100, 4, RED);
  drawTextCentered("THE WORLD'S NEWS IN ONE PICTURE", Math.floor(W / 2), 136, 3, INK);
  fillRect(28, 168, W - 56, 3, INK);

  // 2x2 grid of panels.
  const gx = 28;
  const gy = 184;
  const pw = 476;
  const ph = 320;
  const gap = 16;
  drawPanel(gx, gy, pw, ph, drawHormuz, "HORMUZ: US F-16 DOWN", "PILOT RESCUED AT SEA");
  drawPanel(gx + pw + gap, gy, pw, ph, drawRekoDiq, "REKO DIQ: MILITANTS", "SEIZE MINE, 20+ HOSTAGES");
  drawPanel(gx, gy + ph + gap, pw, ph, drawFujian, "FUJIAN: TUNNEL FIRE", "KILLS 26 IN CHINA");
  drawPanel(gx + pw + gap, gy + ph + gap, pw, ph, drawKyiv, "KYIV: RUSSIAN STRIKE", "KILLS TWO ON FRIDAY");

  // Ticker: the rest of the day's news, two lines.
  const tickY = gy + ph * 2 + gap + 16;
  fillRect(28, tickY, W - 56, 84, NAVY);
  fillRect(28, tickY, W - 56, 3, RED);
  drawTextCentered(
    "ALSO TODAY: TRUMP NAMES MIKE WALTZ PRESS SECRETARY \u2022 BOLTON JAILED 6 MONTHS",
    Math.floor(W / 2), tickY + 14, 2, WHITE,
  );
  drawTextCentered(
    "LAGARDE TO LEAD WORLD ECONOMIC FORUM \u2022 OECD SEES 3.2% GROWTH \u2022 GOLD $3,783",
    Math.floor(W / 2), tickY + 48, 2, WHITE,
  );

  // Credit line.
  drawTextCentered(
    "REPORTED SATURDAY 5 DECEMBER 2026 \u2022 AFP \u2022 AP \u2022 REUTERS \u2022 BBC",
    Math.floor(W / 2), tickY + 100, 2, INK,
  );
}

// ------------------------------------------------------------- PNG encode

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type, "ascii"), data]));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function encodePNG(): Buffer {
  // One filter byte (0 = none) per scanline, RGB triples from the canvas.
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    const rowStart = y * (1 + W * 3);
    raw[rowStart] = 0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const o = rowStart + 1 + x * 3;
      raw[o] = px[i];
      raw[o + 1] = px[i + 1];
      raw[o + 2] = px[i + 2];
    }
  }
  const idat = deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------- gate checks
//
// The same limits the competition gate enforces, checked here before the
// file is written out: whole PNG, 1024x1024, at most 1 MiB.

function gateCheck(png: Buffer): string[] {
  const problems: string[] = [];
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (png[i] !== sig[i]) problems.push("bad PNG signature");
  }
  if (png.readUInt32BE(16) !== W || png.readUInt32BE(20) !== H) {
    problems.push(`wrong dimensions: ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
  }
  if (png.length > 1048576) problems.push(`over 1 MiB: ${png.length} bytes`);
  if (!png.toString("ascii", 8 + 4, 8 + 8).includes("IHDR")) problems.push("missing IHDR");
  return problems;
}

// -------------------------------------------------------------------- main

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const outFile = process.argv[2] ?? join(outDir, "entry.png");

drawPage();
const png = encodePNG();
const problems = gateCheck(png);
if (problems.length > 0) {
  throw new Error(`news-image-20261205: gate check failed: ${problems.join("; ")}`);
}
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, png);
const bytes = statSync(outFile).size;
console.log(`news-image-20261205: drew The Global Ledger, Saturday 5 December 2026`);
console.log(`news-image-20261205: wrote entry.png (${bytes} bytes, 1024x1024) -> ${outFile}`);
console.log(`news-image-20261205: gate checks passed (PNG, 1024x1024, ${bytes} <= 1048576 bytes)`);

// Cross-check the bundled copy when it exists, so a stale entry.png is
// caught rather than silently shipped.
const bundled = join(repoRoot, "entry.png");
try {
  const bundledBytes = readFileSync(bundled);
  if (Buffer.compare(bundledBytes, png) === 0) {
    console.log(`news-image-20261205: output matches bundled entry.png byte for byte`);
  } else {
    console.log(`news-image-20261205: note: output differs from bundled entry.png (${bundledBytes.length} bytes)`);
  }
} catch {
  console.log(`news-image-20261205: note: no bundled entry.png to compare against yet`);
}
