import { Link } from "react-router";
import { Icon, type IconName } from "./icons";
import { heroItems } from "./hero-ring";
import { Ornament } from "./xmas";

type Category = { name: string; slug: string; icon: string | null };

const PERKS: [IconName, string][] = [
  ["bolt", "ได้รหัสทันที"],
  ["lock", "ชำระปลอดภัย"],
  ["shield", "มีรับประกัน"],
];

/** ดาวบนท้องฟ้า (ตำแหน่งคงที่ → server/client ตรงกัน): [x%, y%, ขนาด px, ดีเลย์ s] */
const SKY: [number, number, number, number][] = [
  [6, 22, 2, 0], [14, 58, 1.5, 1.2], [22, 14, 2.5, 0.6], [31, 40, 1.5, 2.1], [38, 72, 2, 1.6], [44, 26, 1.5, 0.3],
  [53, 12, 2, 2.4], [58, 48, 1.5, 0.9], [66, 20, 2.5, 1.8], [72, 62, 1.5, 0.2], [79, 34, 2, 2.7], [86, 16, 1.5, 1.1],
  [92, 46, 2, 0.5], [96, 70, 1.5, 2.2], [48, 86, 1.5, 1.4], [18, 84, 2, 2.9],
];

/** ตำแหน่งลูกบอลโลโก้บนต้นไม้ (% ของกรอบต้นไม้) */
const SPOTS: [number, number][] = [
  [50, 31],
  [39, 47],
  [62, 46],
  [30, 66],
  [52, 63],
  [71, 67],
];

/** ไฟกะพริบบนต้นไม้: [x, y] ใน viewBox 400×480 */
const LIGHTS: [number, number][] = [
  [168, 92], [200, 100], [232, 92],
  [140, 168], [176, 180], [214, 184], [252, 176], [282, 164],
  [104, 262], [146, 278], [190, 286], [234, 284], [276, 274], [312, 258],
  [78, 352], [126, 372], [176, 382], [228, 382], [276, 372], [324, 354],
];
const LIGHT_COLORS = ["#ffd66b", "#ff8a7a", "#9ce8bd", "#ffe9a8", "#ffb36b"];

/** ชั้นใบสน: ยอด → ฐานหยักโค้ง */
function tier(apex: number, base: number, half: number) {
  const bumps = Math.max(3, Math.round((half * 2) / 34));
  const w = (half * 2) / bumps;
  let d = `M200 ${apex} C${200 + half * 0.35} ${apex + (base - apex) * 0.35} ${200 + half * 0.8} ${base - 22} ${200 + half} ${base}`;
  for (let i = 0; i < bumps; i++) {
    const x1 = 200 + half - w * (i + 1);
    d += ` Q${x1 + w / 2} ${base + 13} ${x1} ${base}`;
  }
  d += ` C${200 - half * 0.8} ${base - 22} ${200 - half * 0.35} ${apex + (base - apex) * 0.35} 200 ${apex}Z`;
  // หิมะเกาะตามขอบหยัก
  let snow = `M${200 + half} ${base}`;
  for (let i = 0; i < bumps; i++) {
    const x1 = 200 + half - w * (i + 1);
    snow += ` Q${x1 + w / 2} ${base + 13} ${x1} ${base}`;
  }
  return { d, snow };
}

const TIERS = [tier(196, 410, 172), tier(124, 316, 134), tier(64, 226, 98), tier(22, 142, 62)];

function Tree({ categories }: { categories: Category[] }) {
  const all = heroItems(categories);
  const items = all.filter((it, i) => all.findIndex((x) => x.image === it.image) === i).slice(0, SPOTS.length);
  return (
    <div className="relative mx-auto aspect-[400/480] h-full max-w-full">
      <svg viewBox="0 0 400 480" className="absolute inset-0 h-full w-full" aria-hidden>
        <defs>
          <radialGradient id="xt-glow" cx=".5" cy=".55" r=".5">
            <stop offset="0" stopColor="#ffe9a8" stopOpacity=".32" />
            <stop offset="1" stopColor="#ffe9a8" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="xt-leaf" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4f9e72" />
            <stop offset=".55" stopColor="#2c6a4c" />
            <stop offset="1" stopColor="#1b4634" />
          </linearGradient>
          <linearGradient id="xt-shade" x1="0" y1="0" x2="0" y2="1">
            <stop offset=".6" stopColor="#0f2a20" stopOpacity="0" />
            <stop offset="1" stopColor="#0f2a20" stopOpacity=".35" />
          </linearGradient>
        </defs>
        <ellipse cx="200" cy="270" rx="210" ry="230" fill="url(#xt-glow)" />
        {/* เนินหิมะ */}
        <path d="M-10 480 C40 438 110 428 200 432 C290 428 360 438 410 480Z" fill="#f4f8fb" />
        <path d="M-10 480 C60 452 140 446 200 448 C270 446 340 452 410 480Z" fill="#dce8f0" opacity=".7" />
        {/* ลำต้น */}
        <rect x="182" y="398" width="36" height="40" rx="5" fill="#6b4428" />
        <rect x="182" y="398" width="12" height="40" rx="5" fill="#835634" />
        {/* ชั้นใบ (ล่าง → บน) */}
        {TIERS.map((t, i) => (
          <g key={i}>
            <path d={t.d} fill="url(#xt-leaf)" />
            <path d={t.d} fill="url(#xt-shade)" />
            <path d={t.snow} fill="none" stroke="#f4f8fb" strokeWidth="5" strokeLinecap="round" opacity=".92" />
          </g>
        ))}
        {/* สายไฟ */}
        <g fill="none" stroke="#e8c56b" strokeWidth="1.4" opacity=".55">
          <path d="M160 88 Q200 108 240 88" />
          <path d="M132 160 Q210 198 290 158" />
          <path d="M96 254 Q205 300 320 252" />
          <path d="M70 346 Q200 398 332 348" />
        </g>
        {LIGHTS.map(([x, y], i) => (
          <g key={i} className="xmas-twinkle" style={{ animationDelay: `${(i * 0.37) % 2.4}s` }}>
            <circle cx={x} cy={y} r="7" fill={LIGHT_COLORS[i % LIGHT_COLORS.length]} opacity=".25" />
            <circle cx={x} cy={y} r="3" fill={LIGHT_COLORS[i % LIGHT_COLORS.length]} />
          </g>
        ))}
        {/* กล่องของขวัญ */}
        <Gift x={52} y={404} w={64} h={52} box="#c8453a" ribbon="#f6ead8" />
        <Gift x={104} y={426} w={44} h={32} box="#e8c56b" ribbon="#c8453a" />
        <Gift x={280} y={412} w={58} h={46} box="#f6ead8" ribbon="#2f6b4f" />
        <Gift x={330} y={430} w={36} h={28} box="#2f6b4f" ribbon="#e8c56b" />
      </svg>

      {/* ดาวยอดต้น */}
      <div className="absolute left-1/2 top-[-4%] w-[17%] -translate-x-1/2">
        <div className="xmas-star-glow absolute inset-[-40%] rounded-full" aria-hidden />
        <Ornament name="star" className="relative h-auto w-full drop-shadow-[0_0_12px_rgba(255,214,107,0.6)]" />
      </div>

      {/* ลูกบอลโลโก้แอป — กดไปหน้าหมวดได้ */}
      {items.map((it, i) => {
        const [x, y] = SPOTS[i];
        return (
          <Link
            key={it.key}
            to={it.href}
            title={it.label}
            aria-label={`ดูสินค้า ${it.label}`}
            className="group absolute w-[14%] -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${x}%`, top: `${y}%` }}
          >
            <span className="xmas-bauble block" style={{ animationDelay: `${-i * 0.7}s` }}>
              <span className="mx-auto block h-[0.45em] w-[28%] rounded-t-sm bg-gradient-to-b from-[#f3d68b] to-[#b8862e] text-[10px] sm:text-xs" />
              <span className="block aspect-square overflow-hidden rounded-full bg-white shadow-[0_8px_20px_-6px_rgba(0,0,0,0.55)] ring-2 ring-[#f3d68b] transition-transform duration-300 group-hover:scale-110">
                <img src={it.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function Gift({ x, y, w, h, box, ribbon }: { x: number; y: number; w: number; h: number; box: string; ribbon: string }) {
  const cx = x + w / 2;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="4" fill={box} />
      <rect x={x} y={y} width={w} height={h * 0.22} rx="3" fill="#000" opacity=".1" />
      <rect x={cx - w * 0.09} y={y} width={w * 0.18} height={h} fill={ribbon} />
      <rect x={x} y={y + h * 0.42} width={w} height={h * 0.16} fill={ribbon} opacity=".9" />
      <path d={`M${cx} ${y} c-${w * 0.28} -${h * 0.4} -${w * 0.38} ${h * 0.02} 0 0 c${w * 0.28} -${h * 0.4} ${w * 0.38} ${h * 0.02} 0 0`} fill={ribbon} />
    </g>
  );
}

/** แบนเนอร์หน้าแรกช่วงคริสต์มาส: ท้องฟ้ากลางคืน + พวงมาลัย + ต้นคริสต์มาสที่ห้อยโลโก้แอป */
export function XmasHero({ shopName, tagline, categories }: { shopName?: string; tagline?: string; categories: Category[] }) {
  return (
    <section className="xmas-hero relative isolate overflow-hidden rounded-[2rem] text-white shadow-2xl shadow-[#0f2a20]/40">
      {/* ดาวระยิบระยับ */}
      <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden>
        {SKY.map(([x, y, s, d], i) => (
          <span
            key={i}
            className="xmas-twinkle absolute rounded-full bg-[#fff6dc]"
            style={{ left: `${x}%`, top: `${y}%`, width: s * 2, height: s * 2, animationDelay: `${d}s` }}
          />
        ))}
      </div>

      {/* พวงมาลัยขอบบน + ของห้อย */}
      <div className="pointer-events-none absolute inset-x-[-1%] top-[-2px] z-20 aspect-[1200/130]" aria-hidden>
        <img src="/xmas/garland-hero.svg" alt="" className="h-full w-full" decoding="async" />
        {(
          [
            ["bauble-snow", "50%", "w-[2.6%]"],
            ["drop", "83.33%", "w-[2.2%]"],
          ] as const
        ).map(([name, left, w], i) => (
          <div key={name} className={`xmas-bauble absolute top-[52%] hidden ${w} -translate-x-1/2 sm:block`} style={{ left, animationDelay: `${-i}s` }}>
            <Ornament name={name} className="h-auto w-full" />
          </div>
        ))}
      </div>

      <div className="grid items-end lg:grid-cols-[1fr_1fr]">
        <div className="relative order-2 px-6 pb-14 pt-2 sm:px-10 lg:order-1 lg:self-center lg:py-24 lg:pl-14 lg:pr-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90 ring-1 ring-white/15 backdrop-blur">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75 motion-reduce:hidden" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-300" />
            </span>
            ระบบส่งรหัสอัตโนมัติ 24 ชม.
          </span>
          <h1 className="mt-4 text-3xl font-bold leading-[1.15] tracking-tight sm:text-4xl lg:text-5xl">
            ของขวัญปีนี้
            <br />
            <span className="text-gradient">
              <span className="whitespace-nowrap">ดูหนัง ฟังเพลง</span> <span className="whitespace-nowrap">ครบทุกแอป</span>
            </span>
          </h1>
          <p className="mt-4 max-w-md text-base text-white/75 sm:text-lg">{tagline || shopName}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/products" className="btn group bg-[#fff7ea] px-6 text-[#97291f] shadow-lg shadow-black/20 hover:bg-white">
              เลือกซื้อเลย
              <span className="transition-transform group-hover:translate-x-1">→</span>
            </Link>
            <a href="#apps" className="btn bg-white/10 px-6 text-white ring-1 ring-white/25 hover:bg-white/15">
              ดูแอปทั้งหมด
            </a>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/80">
            {PERKS.map(([i, t]) => (
              <li key={t} className="flex items-center gap-1.5">
                <Icon name={i} className="h-4 w-4 text-[#f3d68b]" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative order-1 h-[340px] pt-12 sm:h-[420px] sm:pt-14 lg:order-2 lg:h-[560px] lg:pt-20">
          <Tree categories={categories} />
        </div>
      </div>

      {/* หิมะพื้นด้านล่าง */}
      <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 -z-[1] h-10 w-full sm:h-14" aria-hidden>
        <path d="M0 60 V34 C150 12 300 40 460 26 C620 12 760 38 920 24 C1040 14 1130 26 1200 20 V60Z" fill="#f4f8fb" opacity=".95" />
        <path d="M0 60 V46 C200 32 380 52 600 42 C820 32 1000 50 1200 38 V60Z" fill="#dce8f0" />
      </svg>
    </section>
  );
}
