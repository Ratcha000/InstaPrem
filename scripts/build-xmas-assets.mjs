#!/usr/bin/env node
/**
 * เตรียมรูปตกแต่งธีมคริสต์มาส: decoration/*.png → public/xmas/*.webp
 * ตัดขอบใส ย่อขนาด แปลงเป็น WebP (รันครั้งเดียว แล้ว commit ไฟล์ผลลัพธ์)
 *
 *   node scripts/build-xmas-assets.mjs
 */
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const SRC = "decoration";
const OUT = "public/xmas";
mkdirSync(OUT, { recursive: true });

/** [ไฟล์ต้นฉบับ, ชื่อผลลัพธ์, ความกว้างสูงสุด, ส่วนที่ตัด (ถ้ามี)] */
const JOBS = [
  ["1.png", "dog", 360],
  ["2.png", "star", 96],
  ["4.png", "lights", 1200],
  ["5.png", "snowflake", 96],
  ["6.png", "bauble", 160],
  ["7.png", "candy", 140],
  ["8.png", "ginger", 180],
  // 3.png มีลูกบอล 4 ลูก → แยกทีละคอลัมน์
  ["3.png", "bell", 120, { left: 371, top: 0, width: 307, height: 1080 }],
  ["3.png", "tree", 120, { left: 680, top: 0, width: 286, height: 1080 }],
  ["3.png", "bauble-snow", 120, { left: 966, top: 0, width: 322, height: 680 }],
  ["3.png", "drop", 120, { left: 1290, top: 0, width: 260, height: 1080 }],
];

for (const [file, name, width, crop] of JOBS) {
  let img = sharp(`${SRC}/${file}`);
  if (crop) img = sharp(await img.extract(crop).png().toBuffer());
  const out = `${OUT}/${name}.webp`;
  await img
    .trim()
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 80, alphaQuality: 90, effort: 6 })
    .toFile(out);
  const meta = await sharp(out).metadata();
  console.log(`${out}  ${meta.width}x${meta.height}  ${(statSync(out).size / 1024).toFixed(1)}KB`);
}

// ---------------- พวงมาลัยสน (วาดเป็น SVG) ----------------
// สุ่มแบบกำหนด seed → ได้ภาพเดิมทุกครั้งที่รัน

function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f = (n) => Math.round(n * 10) / 10;
const NEEDLE = ["#173d2b", "#1f4d36", "#245a3e", "#2a6447", "#357a55", "#4b8f63"];

/** ใบสนตามเส้นโค้ง y(x) — วาดเส้นเข้มก่อน เส้นอ่อนทับด้านบน ให้ดูเป็นพุ่ม */
function needles(curve, x0, x1, { step, per, len, spread, seed, palette = NEEDLE, frost = 0 }) {
  const r = rng(seed);
  const layers = palette.map(() => []);
  const snow = [];
  for (let x = x0; x <= x1; x += step) {
    const y = curve(x);
    const a0 = Math.atan2(curve(x + 1) - y, 1);
    for (let k = 0; k < per; k++) {
      const side = r() < 0.5 ? -1 : 1;
      const a = a0 + side * (0.35 + r() * 1.0) + (r() < 0.5 ? 0 : Math.PI);
      const sx = x + (r() - 0.5) * spread;
      const sy = y + (r() - 0.5) * spread;
      const l = len * (0.7 + r() * 0.6);
      const c = Math.min(palette.length - 1, Math.floor(r() * r() * palette.length * 1.4 + (k / per) * 2));
      layers[c].push(`M${f(sx)} ${f(sy)}l${f(Math.cos(a) * l)} ${f(Math.sin(a) * l)}`);
      // หิมะเกาะปลายใบด้านบน
      if (frost && Math.sin(a) < -0.2 && r() < frost) snow.push(`M${f(sx + Math.cos(a) * l * 0.55)} ${f(sy + Math.sin(a) * l * 0.55)}l${f(Math.cos(a) * l * 0.45)} ${f(Math.sin(a) * l * 0.45)}`);
    }
  }
  const w = len > 11 ? 1.3 : 1;
  return (
    layers
      .map((d, i) => (d.length ? `<path d="${d.join("")}" stroke="${palette[i]}" stroke-width="${f((i < 2 ? 2.2 : 1.7) * w)}" stroke-linecap="round" fill="none"/>` : ""))
      .join("") + (snow.length ? `<path d="${snow.join("")}" stroke="#f4fbff" stroke-width="${f(2.2 * w)}" stroke-linecap="round" fill="none" opacity=".85"/>` : "")
  );
}

function berries(x, y, s = 1) {
  const pts = [
    [0, 0],
    [-4.2, 2.6],
    [3.8, 3],
  ];
  return pts
    .map(
      ([dx, dy]) =>
        `<circle cx="${f(x + dx * s)}" cy="${f(y + dy * s)}" r="${f(3.4 * s)}" fill="url(#berry)"/>` +
        `<circle cx="${f(x + dx * s - 1.1 * s)}" cy="${f(y + dy * s - 1.2 * s)}" r="${f(0.9 * s)}" fill="#fff" opacity=".75"/>`,
    )
    .join("");
}
const bead = (x, y, s = 1) =>
  `<circle cx="${f(x)}" cy="${f(y)}" r="${f(3 * s)}" fill="url(#gold)"/><circle cx="${f(x - 0.9 * s)}" cy="${f(y - 1 * s)}" r="${f(0.8 * s)}" fill="#fff" opacity=".8"/>`;
const light = (x, y, color, s = 1) =>
  `<circle cx="${f(x)}" cy="${f(y)}" r="${f(6 * s)}" fill="${color}" opacity=".22"/><ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(2.4 * s)}" ry="${f(3.4 * s)}" fill="${color}"/>`;

/** โบว์แดงพร้อมหาง */
function bow(x, y, s = 1) {
  const p = (d) => d.replace(/(-?\d+(\.\d+)?)/g, (n) => f(Number(n) * s));
  return `<g transform="translate(${f(x)} ${f(y)})">
<path d="${p("M0 0 L-5 16 L-2 15 L-1 19 Z")}" fill="#97291f"/>
<path d="${p("M0 0 L5 16 L2 15 L1 19 Z")}" fill="#b83a2f"/>
<path d="${p("M0 0 C-6 -9 -16 -9 -15 -1 C-14 5 -6 3 0 0 Z")}" fill="#c8453a" stroke="#8c2a1f" stroke-width="${f(0.8 * s)}"/>
<path d="${p("M0 0 C6 -9 16 -9 15 -1 C14 5 6 3 0 0 Z")}" fill="#c8453a" stroke="#8c2a1f" stroke-width="${f(0.8 * s)}"/>
<path d="${p("M-11 -3 C-8 -5 -5 -4 -3 -1")}" stroke="#f08a7e" stroke-width="${f(1.2 * s)}" fill="none" stroke-linecap="round" opacity=".8"/>
<path d="${p("M11 -3 C8 -5 5 -4 3 -1")}" stroke="#f08a7e" stroke-width="${f(1.2 * s)}" fill="none" stroke-linecap="round" opacity=".8"/>
<ellipse cx="0" cy="0" rx="${f(3.6 * s)}" ry="${f(3.2 * s)}" fill="#a8322a"/>
</g>`;
}

const DEFS = `<defs>
<radialGradient id="berry" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#f0645a"/><stop offset=".6" stop-color="#c0322b"/><stop offset="1" stop-color="#7d1a15"/></radialGradient>
<radialGradient id="gold" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#fff1c2"/><stop offset=".5" stop-color="#e8c56b"/><stop offset="1" stop-color="#a87a22"/></radialGradient>
</defs>`;
const LIGHTS = ["#ffd66b", "#ff7a6b", "#8fe3b0", "#ffd66b", "#ffb36b"];

function writeSvg(name, w, h, body) {
  const out = `${OUT}/${name}.svg`;
  writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${DEFS}${body}</svg>`);
  console.log(`${out}  ${(statSync(out).size / 1024).toFixed(1)}KB`);
}

// พวงมาลัยบนการ์ดสินค้า: โค้งจากมุมซ้ายไปมุมขวา + พวงสั้นห้อยลงข้างการ์ดทั้งสองด้าน + โบว์ที่มุม
{
  const W = 320, H = 92, top = 14, sag = 22, edge = 12, drop = 50;
  const curve = (x) => top + sag * Math.sin((Math.PI * (x - edge)) / (W - edge * 2));
  const opts = { step: 1.4, per: 4, len: 12, spread: 10 };
  // พวงข้าง: วาดเป็นเส้นตรงแนวนอนแล้วหมุนลง 90°
  const side = (cx, seed) =>
    `<g transform="rotate(90 ${cx} ${top})">${needles(() => top, cx, cx + drop, { ...opts, seed, len: 10, spread: 8 })}</g>`;
  let body = side(edge, 3) + side(W - edge, 5);
  body += needles(curve, edge, W - edge, { ...opts, seed: 7 });
  body += bead(edge, top + drop + 2, 1.2) + bead(W - edge, top + drop + 2, 1.2);
  body += berries(edge + 1, top + drop * 0.55, 0.9) + berries(W - edge - 1, top + drop * 0.55, 0.9);
  [0.2, 0.5, 0.8].forEach((u, i) => {
    const x = edge + u * (W - edge * 2);
    body += berries(x, curve(x) + 3, i === 1 ? 1.35 : 1.15);
  });
  [0.34, 0.66].forEach((u) => {
    const x = edge + u * (W - edge * 2);
    body += bead(x, curve(x) + 5, 1.15);
  });
  [0.11, 0.42, 0.58, 0.89].forEach((u, i) => {
    const x = edge + u * (W - edge * 2);
    body += light(x, curve(x) + 7, LIGHTS[i], 1.15);
  });
  body += bow(edge + 2, top - 1, 1.25) + bow(W - edge - 2, top - 1, 1.25);
  writeSvg("garland-card", W, H, body);
}

// พวงมาลัยขอบบน Hero: 3 โค้ง ห้อยลูกบอลที่จุดต่ำสุด (16.7%, 50%, 83.3%)
{
  const W = 1200, H = 130, top = 12, sag = 46, n = 3;
  const curve = (x) => top + sag * Math.abs(Math.sin((Math.PI * n * x) / W));
  const palette = ["#1d4a34", "#2f6b4f", "#3b8060", "#4b9a70", "#5cae80", "#6fb68c"];
  let body = needles(curve, 0, W, { step: 1.5, per: 5, len: 19, spread: 17, seed: 11, palette, frost: 0.06 });
  for (let i = 0; i < n; i++) {
    const a = (W / n) * i;
    [0.22, 0.78].forEach((u) => (body += berries(a + u * (W / n), curve(a + u * (W / n)) + 4, 1.7)));
    [0.36, 0.64].forEach((u, k) => (body += light(a + u * (W / n), curve(a + u * (W / n)) + 11, LIGHTS[(i + k) % LIGHTS.length], 1.9)));
    [0.1, 0.9].forEach((u) => (body += bead(a + u * (W / n), curve(a + u * (W / n)) + 7, 1.7)));
  }
  for (let i = 1; i < n; i++) body += bow((W / n) * i, top, 2.1);
  writeSvg("garland-hero", W, H, body);
}
