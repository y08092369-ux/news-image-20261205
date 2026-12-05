// The Global Ledger — Saturday 5 December 2026.
//
// A newspaper front page drawn entirely by this program: a pixel canvas,
// a hand-built 5x7 capital-letter font, four flat editorial illustrations,
// and a from-scratch PNG encoder (zlib deflate + CRC32). Node 22,
// standard library only, no network, no randomness, no clock input —
// every run writes byte-identical output.
//
// Stories as reported on 5 December 2026:
//   HORMUZ  — a US F-16 went down near the Strait of Hormuz; the pilot
//             ejected and was rescued at sea; Iran claimed it shot the jet down.
//   REKO DIQ — Balochistan militants stormed the Reko Diq mine in Pakistan
//             early Saturday, killing several and taking 20+ workers hostage,
//             including foreign nationals.
//   FUJIAN  — a truck fire in a highway tunnel in Fujian, China, on Friday
//             evening killed 26 people.
//   KYIV    — a Russian attack on Kyiv on Friday evening killed two people.
// Ticker: Trump named Mike Waltz press secretary; Bolton jailed 6 months;
// Lagarde to lead the World Economic Forum; OECD sees 3.2% growth;
// gold $3,783 an ounce.

import { deflateSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------

const PAGE_W = 1024;
const PAGE_H = 1024;
const MAX_BYTES = 1048576;

type Rgb = [number, number, number];

const PAPER: Rgb = [248, 243, 232];
const INK: Rgb = [20, 30, 52];
const INK_SOFT: Rgb = [52, 64, 92];
const GOLD: Rgb = [196, 146, 52];
const GOLD_PALE: Rgb = [226, 190, 110];
const CREAM: Rgb = [250, 246, 238];
const WHITE: Rgb = [255, 255, 255];
const GREY: Rgb = [120, 124, 132];
const DARK_GREY: Rgb = [70, 74, 82];

const SKY_DAY: Rgb = [186, 214, 233];
const SEA: Rgb = [46, 111, 158];
const SEA_DEEP: Rgb = [30, 84, 126];
const SUN: Rgb = [244, 196, 92];
const JET: Rgb = [96, 102, 112];
const ORANGE: Rgb = [232, 104, 32];
const RESCUE: Rgb = [224, 82, 24];

const SAND: Rgb = [216, 176, 106];
const DESERT_SKY: Rgb = [244, 222, 178];
const STEEL: Rgb = [74, 59, 44];
const SIGN_RED: Rgb = [176, 40, 32];

const NIGHT: Rgb = [16, 24, 46];
const NIGHT_DEEP: Rgb = [10, 15, 30];
const FLAME: Rgb = [240, 110, 24];
const FLAME_HOT: Rgb = [250, 190, 40];
const SMOKE: Rgb = [150, 152, 158];
const ROCK: Rgb = [96, 96, 100];
const WINDOW_LIT: Rgb = [250, 204, 92];

const canvas = new Uint8Array(PAGE_W * PAGE_H * 3);

function put(x: number, y: number, c: Rgb): void {
  if (x < 0 || y < 0 || x >= PAGE_W || y >= PAGE_H) return;
  const i = (y * PAGE_W + x) * 3;
  canvas[i] = c[0];
  canvas[i + 1] = c[1];
  canvas[i + 2] = c[2];
}

function block(x: number, y: number, w: number, h: number, c: Rgb): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(PAGE_W, x + w);
  const y1 = Math.min(PAGE_H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = (yy * PAGE_W + xx) * 3;
      canvas[i] = c[0];
      canvas[i + 1] = c[1];
      canvas[i + 2] = c[2];
    }
  }
}

function outline(x: number, y: number, w: number, h: number, c: Rgb, t: number): void {
  block(x, y, w, t, c);
  block(x, y + h - t, w, t, c);
  block(x, y, t, h, c);
  block(x + w - t, y, t, h, c);
}

// Filled disc centred at (cx, cy) with radius r.
function disc(cx: number, cy: number, r: number, c: Rgb): void {
  for (let yy = cy - r; yy <= cy + r; yy++) {
    const dy = yy - cy;
    const dx = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    for (let xx = cx - dx; xx <= cx + dx; xx++) put(xx, yy, c);
  }
}

// Upper half of a disc (rows at or above cy). Optionally only the columns
// between xLo and xHi, so a canopy can be striped.
function dome(
  cx: number,
  cy: number,
  r: number,
  c: Rgb,
  xLo?: number,
  xHi?: number,
): void {
  for (let yy = cy - r; yy <= cy; yy++) {
    const dy = yy - cy;
    const dx = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    const a = Math.max(cx - dx, xLo === undefined ? -1e9 : xLo);
    const b = Math.min(cx + dx, xHi === undefined ? 1e9 : xHi);
    for (let xx = a; xx <= b; xx++) put(xx, yy, c);
  }
}

// Filled triangle by scanline interpolation.
function tri(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  c: Rgb,
): void {
  const pts: [number, number][] = [
    [ax, ay],
    [bx, by],
    [cx, cy],
  ].sort((p, q) => p[1] - q[1]);
  const [top, mid, bot] = pts;
  const span = (y: number, p: [number, number], q: [number, number]): number =>
    q[1] === p[1] ? p[0] : p[0] + ((y - p[1]) * (q[0] - p[0])) / (q[1] - p[1]);
  const yStart = Math.max(0, Math.ceil(top[1]));
  const yEnd = Math.min(PAGE_H - 1, Math.floor(bot[1]));
  for (let y = yStart; y <= yEnd; y++) {
    const xa = span(y, top, bot);
    const xb = y < mid[1] ? span(y, top, mid) : span(y, mid, bot);
    const lo = Math.max(0, Math.ceil(Math.min(xa, xb)));
    const hi = Math.min(PAGE_W - 1, Math.floor(Math.max(xa, xb)));
    for (let x = lo; x <= hi; x++) put(x, y, c);
  }
}

// Bresenham segment.
function seg(x0: number, y0: number, x1: number, y1: number, c: Rgb): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    put(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

// A thick segment, drawn as a chain of small discs.
function thickSeg(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w: number,
  c: Rgb,
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(len));
  const r = Math.max(1, Math.floor(w / 2));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    disc(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), r, c);
  }
}

// Explosion burst: hot core, warm ring, radiating spikes.
function burst(cx: number, cy: number, r: number): void {
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const tip = r * (1.35 + (k % 2) * 0.35);
    const base = r * 0.45;
    const bx = Math.round(cx + Math.cos(a) * base);
    const by = Math.round(cy + Math.sin(a) * base);
    const tx = Math.round(cx + Math.cos(a) * tip);
    const ty = Math.round(cy + Math.sin(a) * tip);
    const px = Math.round(cx + Math.cos(a + 0.5) * base * 0.7);
    const py = Math.round(cy + Math.sin(a + 0.5) * base * 0.7);
    tri(bx, by, tx, ty, px, py, k % 2 === 0 ? FLAME : FLAME_HOT);
  }
  disc(cx, cy, Math.round(r * 0.62), FLAME);
  disc(cx, cy, Math.round(r * 0.34), FLAME_HOT);
  disc(cx, cy, Math.round(r * 0.16), WHITE);
}

// ---------------------------------------------------------------------------
// 5x7 capital-letter font, glyphs drawn by hand for this page.
// Each glyph is 7 rows of 5 cells; '#' is ink, '.' is empty.
// ---------------------------------------------------------------------------

const FONT: Record<string, string[]> = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "0": [".###.", "#..##", "#.#.#", "##..#", "#...#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "...#.", "..#..", "..#..", "..#.."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  ".": [".....", ".....", ".....", ".....", ".....", ".....", "..#.."],
  ",": [".....", ".....", ".....", ".....", ".....", "..#..", ".#..."],
  ":": [".....", "..#..", ".....", ".....", ".....", "..#..", "....."],
  "\u2022": [".....", ".....", "..#..", ".....", ".....", ".....", "....."],
  "-": [".....", ".....", ".....", ".###.", ".....", ".....", "....."],
  "/": ["....#", "....#", "...#.", "...#.", "..#..", "..#..", ".#..."],
  "+": [".....", "..#..", "..#..", ".###.", "..#..", "..#..", "....."],
  "%": ["##..#", "##.#.", "...#.", "..#..", ".#...", "#.##.", "#..##"],
  $: ["..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
  "'": ["..#..", "..#..", ".....", ".....", ".....", ".....", "....."],
  "(": ["...#.", "..#..", ".#...", ".#...", ".#...", "..#..", "...#."],
  ")": [".#...", "..#..", "...#.", "...#.", "...#.", "..#..", ".#..."],
};

function textWidth(text: string, scale: number): number {
  return text.length * 6 * scale - scale;
}

function drawTextLeft(text: string, x: number, y: number, scale: number, c: Rgb): void {
  let cx = x;
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[" "];
    for (let r = 0; r < 7; r++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[r][col] === "#") {
          block(cx + col * scale, y + r * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCentred(text: string, cx: number, y: number, scale: number, c: Rgb): void {
  drawTextLeft(text, Math.round(cx - textWidth(text, scale) / 2), y, scale, c);
}

// ---------------------------------------------------------------------------
// Panels. Each panel is 484 wide and 336 tall: a 244-tall illustration and
// a 92-tall caption band underneath.
// ---------------------------------------------------------------------------

const PANEL_W = 484;
const PANEL_H = 336;
const ART_H = 244;
const CAP_H = PANEL_H - ART_H;

function panelShell(px: number, py: number): void {
  block(px, py, PANEL_W, PANEL_H, CREAM);
  outline(px, py, PANEL_W, PANEL_H, INK, 3);
}

function panelCaption(px: number, py: number, line1: string, line2: string): void {
  const cy = py + ART_H;
  block(px, cy, PANEL_W, CAP_H, INK);
  block(px, cy, PANEL_W, 3, GOLD);
  drawTextCentred(line1, px + PANEL_W / 2, cy + 16, 3, WHITE);
  drawTextCentred(line2, px + PANEL_W / 2, cy + 52, 3, GOLD_PALE);
}

// 1. HORMUZ — jet down at sea, pilot under a striped canopy, rescue boat.
function panelHormuz(px: number, py: number): void {
  panelShell(px, py);
  block(px + 3, py + 3, PANEL_W - 6, 150, SKY_DAY);
  block(px + 3, py + 153, PANEL_W - 6, ART_H - 156, SEA);
  block(px + 3, py + 153, PANEL_W - 6, 4, SEA_DEEP);
  disc(px + 408, py + 46, 26, SUN);
  disc(px + 408, py + 46, 18, GOLD_PALE);
  // Diving jet, nose down toward the sea: tapered fuselage, swept wing,
  // tail fin at the rear, and a faint smoke trail behind it.
  tri(px + 148, py + 48, px + 172, py + 82, px + 312, py + 182, JET);
  tri(px + 172, py + 82, px + 296, py + 196, px + 312, py + 182, DARK_GREY);
  tri(px + 214, py + 104, px + 152, py + 162, px + 196, py + 138, JET);
  tri(px + 148, py + 48, px + 176, py + 52, px + 158, py + 94, JET);
  disc(px + 268, py + 150, 5, WHITE);
  disc(px + 138, py + 42, 4, SMOKE);
  disc(px + 124, py + 34, 3, SMOKE);
  // Parachute canopy, striped orange and white, with shroud lines.
  const canopyCx = px + 108;
  const canopyCy = py + 96;
  dome(canopyCx, canopyCy, 32, ORANGE, canopyCx - 32, canopyCx - 12);
  dome(canopyCx, canopyCy, 32, WHITE, canopyCx - 11, canopyCx + 11);
  dome(canopyCx, canopyCy, 32, ORANGE, canopyCx + 12, canopyCx + 32);
  seg(canopyCx - 30, canopyCy - 2, canopyCx - 4, canopyCy + 52, WHITE);
  seg(canopyCx, canopyCy - 2, canopyCx, canopyCy + 52, WHITE);
  seg(canopyCx + 30, canopyCy - 2, canopyCx + 4, canopyCy + 52, WHITE);
  disc(canopyCx, canopyCy + 56, 5, INK);
  block(canopyCx - 5, canopyCy + 60, 10, 16, INK);
  // Rescue boat racing in, white wake behind it.
  const bx = px + 300;
  const by = py + 196;
  seg(bx - 96, by + 8, bx - 8, by + 8, WHITE);
  seg(bx - 80, by + 16, bx - 12, by + 16, WHITE);
  block(bx, by - 14, 34, 14, RESCUE);
  tri(bx + 34, by - 14, bx + 66, by, bx + 34, by, RESCUE);
  block(bx + 6, by - 26, 22, 12, WHITE);
  outline(bx + 6, by - 26, 22, 12, RESCUE, 2);
  disc(bx + 12, by + 2, 4, INK);
  disc(bx + 52, by + 2, 4, INK);
  // Spray where the jet's nose meets the sea.
  tri(px + 306, py + 186, px + 316, py + 164, px + 326, py + 186, WHITE);
  tri(px + 322, py + 188, px + 332, py + 170, px + 340, py + 188, WHITE);
  panelCaption(px, py, "HORMUZ: US F-16 DOWN", "PILOT RESCUED AT SEA");
}

// 2. REKO DIQ — mine headframe in the desert behind a NO ENTRY fence.
function panelRekoDiq(px: number, py: number): void {
  panelShell(px, py);
  block(px + 3, py + 3, PANEL_W - 6, 92, DESERT_SKY);
  block(px + 3, py + 95, PANEL_W - 6, ART_H - 98, SAND);
  disc(px + 408, py + 44, 24, SUN);
  // Headframe tower.
  const topY = py + 58;
  const baseY = py + ART_H - 6;
  thickSeg(px + 188, baseY, px + 214, topY, 8, STEEL);
  thickSeg(px + 296, baseY, px + 270, topY, 8, STEEL);
  seg(px + 200, py + 110, px + 284, py + 110, STEEL);
  seg(px + 206, py + 148, px + 278, py + 148, STEEL);
  seg(px + 212, py + 186, px + 272, py + 186, STEEL);
  seg(px + 196, py + 128, px + 278, py + 168, STEEL);
  seg(px + 288, py + 128, px + 206, py + 168, STEEL);
  block(px + 204, topY - 10, 76, 12, STEEL);
  disc(px + 242, topY - 22, 14, DARK_GREY);
  disc(px + 242, topY - 22, 6, GOLD);
  seg(px + 242, topY - 22, px + 242, topY + 60, STEEL);
  seg(px + 242, topY + 60, px + 242, baseY, STEEL);
  // Rocks.
  disc(px + 60, py + 216, 12, ROCK);
  disc(px + 88, py + 224, 8, ROCK);
  disc(px + 420, py + 222, 10, ROCK);
  // Fence across the foreground.
  seg(px + 20, py + 196, px + 464, py + 196, INK);
  seg(px + 20, py + 214, px + 464, py + 214, INK);
  for (let fx = px + 20; fx <= px + 464; fx += 44) {
    seg(fx, py + 188, fx, py + 232, INK);
  }
  // NO ENTRY sign on the fence.
  const sx = px + 330;
  const sy = py + 168;
  block(sx, sy, 118, 36, WHITE);
  outline(sx, sy, 118, 36, SIGN_RED, 3);
  drawTextCentred("NO ENTRY", sx + 59, sy + 11, 2, SIGN_RED);
  panelCaption(px, py, "REKO DIQ: MINE STORMED", "20+ WORKERS HELD HOSTAGE");
}

// 3. FUJIAN — night tunnel mouth, flames, smoke, a truck stopped short.
function panelFujian(px: number, py: number): void {
  panelShell(px, py);
  block(px + 3, py + 3, PANEL_W - 6, ART_H - 6, NIGHT);
  // Mountain shoulders on both sides of the tunnel mouth.
  tri(px + 3, py + ART_H - 6, px + 3, py + 96, px + 180, py + ART_H - 6, NIGHT_DEEP);
  tri(px + PANEL_W - 3, py + ART_H - 6, px + PANEL_W - 3, py + 96, px + 304, py + ART_H - 6, NIGHT_DEEP);
  // Tunnel mouth: grey rim, black opening.
  const tx = px + 168;
  const ty = py + 108;
  dome(tx + 74, ty, 76, GREY);
  block(tx - 2, ty, 152, 132, GREY);
  dome(tx + 74, ty, 64, NIGHT_DEEP);
  block(tx + 10, ty, 128, 132, NIGHT_DEEP);
  // Flames pouring out of the mouth.
  tri(tx + 24, ty + 132, tx + 46, ty + 62, tx + 68, ty + 132, FLAME);
  tri(tx + 56, ty + 132, tx + 80, ty + 44, tx + 104, ty + 132, FLAME_HOT);
  tri(tx + 92, ty + 132, tx + 116, ty + 66, tx + 138, ty + 132, FLAME);
  tri(tx + 66, ty + 132, tx + 80, ty + 92, tx + 94, ty + 132, FLAME_HOT);
  // Smoke drifting up.
  disc(tx + 40, ty - 34, 16, SMOKE);
  disc(tx + 74, ty - 52, 20, SMOKE);
  disc(tx + 112, ty - 30, 14, SMOKE);
  disc(tx + 96, ty - 74, 12, SMOKE);
  // Road and the truck stopped short of the mouth.
  block(px + 3, py + ART_H - 42, PANEL_W - 6, 36, DARK_GREY);
  seg(px + 20, py + ART_H - 24, px + 90, py + ART_H - 24, WHITE);
  seg(px + 120, py + ART_H - 24, px + 190, py + ART_H - 24, WHITE);
  const ux = px + 330;
  const uy = py + ART_H - 78;
  block(ux, uy, 96, 34, SIGN_RED);
  block(ux + 96, uy + 6, 34, 28, FLAME);
  block(ux + 102, uy + 12, 22, 12, SKY_DAY);
  disc(ux + 16, uy + 36, 7, INK);
  disc(ux + 78, uy + 36, 7, INK);
  disc(ux + 116, uy + 36, 7, INK);
  disc(ux + 132, uy + 20, 4, FLAME_HOT);
  tri(ux + 96, uy + 6, ux + 108, uy - 16, ux + 120, uy + 6, FLAME);
  panelCaption(px, py, "FUJIAN: TUNNEL FIRE", "KILLS 26 IN CHINA");
}

// 4. KYIV — night skyline under attack, bursts over the rooftops.
function panelKyiv(px: number, py: number): void {
  panelShell(px, py);
  block(px + 3, py + 3, PANEL_W - 6, ART_H - 6, NIGHT);
  // Stars.
  const stars: [number, number][] = [
    [40, 26], [96, 52], [150, 20], [210, 44], [268, 24], [330, 58],
    [392, 30], [448, 50], [60, 84], [180, 76], [300, 88], [420, 84],
  ];
  for (const [sx, sy] of stars) disc(px + sx, py + sy, 2, WHITE);
  // Crescent moon.
  disc(px + 420, py + 40, 18, GOLD_PALE);
  disc(px + 428, py + 34, 16, NIGHT);
  // Explosions over the rooftops.
  burst(px + 132, py + 66, 26);
  burst(px + 336, py + 52, 20);
  disc(px + 132, py + 100, 14, SMOKE);
  disc(px + 336, py + 82, 11, SMOKE);
  disc(px + 108, py + 92, 9, SMOKE);
  // Skyline.
  const roofs: [number, number, number][] = [
    [6, 150, 62], [72, 118, 70], [146, 168, 54], [204, 132, 66],
    [274, 176, 48], [326, 122, 72], [402, 158, 58], [464, 140, 14],
  ];
  for (const [rx, rh, rw] of roofs) {
    block(px + rx, py + ART_H - 6 - rh, rw, rh, NIGHT_DEEP);
    outline(px + rx, py + ART_H - 6 - rh, rw, rh, INK_SOFT, 1);
  }
  // Lit windows, a fixed pattern so the picture never changes.
  for (let wy = 0; wy < 4; wy++) {
    for (let wx = 0; wx < 22; wx++) {
      if ((wx * 3 + wy * 5) % 4 === 0) {
        put(px + 18 + wx * 20, py + ART_H - 34 - wy * 30, WINDOW_LIT);
        put(px + 19 + wx * 20, py + ART_H - 34 - wy * 30, WINDOW_LIT);
        put(px + 18 + wx * 20, py + ART_H - 33 - wy * 30, WINDOW_LIT);
        put(px + 19 + wx * 20, py + ART_H - 33 - wy * 30, WINDOW_LIT);
      }
    }
  }
  panelCaption(px, py, "KYIV: RUSSIAN STRIKE", "KILLS TWO ON FRIDAY");
}

// ---------------------------------------------------------------------------
// Front page assembly
// ---------------------------------------------------------------------------

function buildPage(): void {
  block(0, 0, PAGE_W, PAGE_H, PAPER);

  // Masthead.
  block(0, 0, PAGE_W, 150, INK);
  block(0, 146, PAGE_W, 4, GOLD);
  drawTextCentred("THE GLOBAL LEDGER", PAGE_W / 2, 26, 6, CREAM);
  drawTextCentred("SATURDAY 5 DECEMBER 2026", PAGE_W / 2, 84, 3, GOLD_PALE);
  drawTextCentred("FOUR STORIES THAT SHAPED THE DAY", PAGE_W / 2, 118, 2, WHITE);

  // 2x2 grid of panels.
  panelHormuz(20, 166);
  panelRekoDiq(520, 166);
  panelFujian(20, 514);
  panelKyiv(520, 514);

  // Ticker.
  block(0, 862, PAGE_W, 66, INK);
  block(0, 862, PAGE_W, 3, GOLD);
  block(0, 925, PAGE_W, 3, GOLD);
  drawTextCentred(
    "TRUMP NAMES MIKE WALTZ PRESS SECRETARY \u2022 BOLTON JAILED 6 MONTHS",
    PAGE_W / 2,
    872,
    2,
    WHITE,
  );
  drawTextCentred(
    "LAGARDE TO LEAD WORLD ECONOMIC FORUM \u2022 OECD SEES 3.2% GROWTH \u2022 GOLD $3,783",
    PAGE_W / 2,
    894,
    2,
    GOLD_PALE,
  );

  // Credit line.
  drawTextCentred("ALL STORIES AS REPORTED ON 5 DECEMBER 2026", PAGE_W / 2, 944, 2, INK_SOFT);
  drawTextCentred("DRAWN BY PROGRAM - NO REAL PERSON DEPICTED", PAGE_W / 2, 966, 2, INK_SOFT);
}

// ---------------------------------------------------------------------------
// PNG encoder: signature, IHDR, IDAT (zlib deflate), IEND, CRC32.
// ---------------------------------------------------------------------------

const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table.push(c >>> 0);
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

function encodePng(): Buffer {
  const raw = Buffer.alloc(PAGE_H * (1 + PAGE_W * 3));
  for (let y = 0; y < PAGE_H; y++) {
    const rowStart = y * (1 + PAGE_W * 3);
    raw[rowStart] = 0; // filter: none
    raw.set(canvas.subarray(y * PAGE_W * 3, (y + 1) * PAGE_W * 3), rowStart + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(PAGE_W, 0);
  ihdr.writeUInt32BE(PAGE_H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Gate checks: the file must be a whole 1024x1024 PNG under 1 MiB.
// ---------------------------------------------------------------------------

function gate(png: Buffer, label: string): void {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!png.subarray(0, 8).equals(sig)) {
    throw new Error(`${label}: bad PNG signature`);
  }
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  if (w !== PAGE_W || h !== PAGE_H) {
    throw new Error(`${label}: expected 1024x1024, got ${w}x${h}`);
  }
  if (png.length > MAX_BYTES) {
    throw new Error(`${label}: ${png.length} bytes exceeds 1048576`);
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const outPath = process.argv[2] ?? join(outDir, "entry.png");

  buildPage();
  const png = encodePng();
  gate(png, "generated");

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, png);

  // Cross-check: read the file back and verify it is exactly what we wrote
  // and still passes the gate.
  const back = readFileSync(outPath);
  if (!back.equals(png)) {
    throw new Error("written file differs from generated bytes");
  }
  gate(back, "written");

  console.log(`wrote ${outPath} (${png.length} bytes, 1024x1024)`);
}

main();
