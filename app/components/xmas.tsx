import { useEffect, useState } from "react";

/**
 * ธีมคริสต์มาสของหน้าลูกค้า — ปิดทั้งธีมได้ที่ค่านี้ค่าเดียว
 * (สี/ปุ่ม/การ์ด อยู่ใน app.css ใต้ .theme-xmas ซึ่งจะไม่ถูกใส่เมื่อ XMAS = false)
 */
export const XMAS = true;

export type XmasImage =
  | "dog"
  | "star"
  | "lights"
  | "snowflake"
  | "bauble"
  | "ginger"
  | "candy"
  | "bell"
  | "tree"
  | "bauble-snow"
  | "drop";

/** ขนาดจริงของไฟล์ใน public/xmas (กันหน้ากระตุกตอนโหลด) */
const SIZE: Record<XmasImage, [number, number]> = {
  dog: [360, 207],
  star: [96, 93],
  lights: [1200, 118],
  snowflake: [96, 92],
  bauble: [160, 247],
  ginger: [180, 214],
  candy: [140, 223],
  bell: [120, 271],
  tree: [120, 403],
  "bauble-snow": [120, 232],
  drop: [120, 412],
};

/** รูปตกแต่ง 1 ชิ้น — ซ่อนจาก screen reader และไม่รับการคลิก */
export function Ornament({ name, className = "" }: { name: XmasImage; className?: string }) {
  if (!XMAS) return null;
  const [w, h] = SIZE[name];
  return (
    <img
      src={`/xmas/${name}.webp`}
      alt=""
      aria-hidden
      width={w}
      height={h}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={`pointer-events-none select-none ${className}`}
    />
  );
}

/** สายไฟคริสต์มาสใต้หัวเว็บ */
export function Lights() {
  if (!XMAS) return null;
  return <div aria-hidden className="xmas-lights pointer-events-none h-[18px] md:h-6" />;
}

const FLAKES = 14;

/** หิมะตกเบาๆ ทั้งหน้า — สร้างหลังโหลดหน้า (ค่าสุ่มไม่ตรงกับ server) และปิดเองเมื่อเครื่องตั้งลดการเคลื่อนไหว */
export function Snowfall() {
  const [flakes, setFlakes] = useState<{ left: number; size: number; dur: number; delay: number; sway: number }[]>([]);
  useEffect(() => {
    if (!XMAS || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setFlakes(
      Array.from({ length: FLAKES }, () => ({
        left: Math.random() * 100,
        size: 8 + Math.random() * 10,
        dur: 14 + Math.random() * 12,
        delay: -Math.random() * 26,
        sway: 3 + Math.random() * 3,
      })),
    );
  }, []);
  if (!flakes.length) return null;
  return (
    <div aria-hidden className="xmas-snow pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {flakes.map((f, i) => (
        <span
          key={i}
          className="xmas-flake"
          style={{ left: `${f.left}%`, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s` }}
        >
          <img
            src="/xmas/snowflake.webp"
            alt=""
            width={f.size}
            height={f.size}
            style={{ animationDuration: `${f.sway}s` }}
          />
        </span>
      ))}
    </div>
  );
}

/** หน้าว่าง (ตะกร้าว่าง / ยังไม่มีสินค้า) — รูปตกแต่งเหนือข้อความ (น้องหมาอยู่ที่ footer แล้ว จึงไม่ใช้ซ้ำ) */
export function XmasEmptyArt({ name = "ginger", className = "" }: { name?: XmasImage; className?: string }) {
  return <Ornament name={name} className={`mx-auto mb-3 h-auto ${name === "dog" ? "w-36" : "w-16"} ${className}`} />;
}

/** ของที่ห้อยจากสายไฟ: [รูป, ตำแหน่ง %, ความยาวด้าย px, ความกว้าง class, ซ่อนบนมือถือ] */
const HANGING: [XmasImage, number, number, string, boolean][] = [
  ["ginger", 6, 18, "w-9", false],
  ["star", 17, 34, "w-7", true],
  ["bauble", 28, 10, "w-7", false],
  ["candy", 39, 28, "w-6", true],
  ["ginger", 50, 40, "w-10", false],
  ["bauble-snow", 61, 14, "w-6", true],
  ["candy", 72, 30, "w-6", false],
  ["star", 83, 12, "w-7", true],
  ["ginger", 94, 26, "w-9", false],
];

/** สายไฟคั่นเนื้อหา มีคุกกี้ ลูกอม ดาว ลูกบอล ห้อยด้ายลงมาแกว่งเบาๆ */
export function HangingLights({ className = "", seed = 0 }: { className?: string; seed?: number }) {
  if (!XMAS) return null;
  return (
    <div aria-hidden className={`pointer-events-none relative h-28 select-none sm:h-32 ${className}`}>
      <div className="xmas-lights absolute inset-x-0 top-0 h-6" />
      {HANGING.map(([name, left, len, w, mobileHidden], i) => {
        // seed สลับความยาวด้ายระหว่างเส้นคั่น ให้แต่ละเส้นไม่ซ้ำกัน
        const l = seed % 2 ? 50 - len : len;
        return (
          <div
            key={i}
            className={`xmas-bauble absolute top-3 flex -translate-x-1/2 flex-col items-center ${mobileHidden ? "hidden sm:flex" : ""}`}
            style={{ left: `${left}%`, animationDelay: `${-((i * 0.53 + seed) % 3.4)}s` }}
          >
            <span className="w-px bg-[#9a8670]/70" style={{ height: l }} />
            <Ornament name={name} className={`h-auto ${w} drop-shadow-[0_4px_6px_rgba(90,40,20,0.18)]`} />
          </div>
        );
      })}
    </div>
  );
}
