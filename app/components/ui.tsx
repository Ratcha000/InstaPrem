import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { formatBaht } from "~/lib/money";
import { brandFor, categoryLogoUrl } from "~/lib/brands";
import { TICKET_STATUS, type TicketStatus } from "~/lib/tickets";
import { useTilt } from "./motion";
import { Ornament, XMAS } from "./xmas";
import { shopUI } from "~/lib/shop-ui";

export function imgUrl(key: string | null | undefined) {
  return key ? `/img/${key}` : null;
}

/** โลโก้หมวด (แอป) — ถ้ายังไม่อัปโหลดโลโก้ จะแสดงตัวอักษรแรกของชื่อ */
export function CategoryLogo({ icon, name, className = "h-6 w-6" }: { icon: string | null | undefined; name: string; className?: string }) {
  const url = categoryLogoUrl(icon, name);
  return url ? (
    <img src={url} alt="" loading="lazy" className={`shrink-0 rounded-[22%] object-cover ${className}`} />
  ) : (
    <span className={`flex shrink-0 items-center justify-center rounded-md bg-brand-100 text-[0.7em] font-bold text-brand-700 ${className}`} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function CopyButton({ value, label = "คัดลอก", className = "" }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`btn-outline min-h-9 shrink-0 px-3 text-xs ${className}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
        } catch {
          const ta = document.createElement("textarea");
          ta.value = value;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "คัดลอกแล้ว" : label}
    </button>
  );
}

export function Price({ price, compareAt, className = "" }: { price: number; compareAt?: number | null; className?: string }) {
  return (
    <span className={`inline-flex items-baseline gap-2 ${className}`}>
      <span className="font-bold text-brand-700">{formatBaht(price)}</span>
      {compareAt && compareAt > price ? (
        <span className="text-xs text-slate-400 line-through">{formatBaht(compareAt)}</span>
      ) : null}
    </span>
  );
}

/** รูปสินค้า — ถ้าไม่มีรูป ใช้โลโก้แอปที่ตรงกับชื่อ (ถ้ามี) บนพื้นสีของแบรนด์ */
export function ProductImage({ src, name, hint, className = "" }: { src: string | null; name: string; hint?: string | null; className?: string }) {
  const url = imgUrl(src);
  if (url) return <img src={url} alt={name} loading="lazy" decoding="async" className={`object-cover ${className}`} />;
  const brand = brandFor(name, hint);
  if (brand) {
    return (
      <div
        className={`relative flex items-center justify-center overflow-hidden ${className}`}
        style={{ background: `radial-gradient(120% 90% at 50% 0%, ${brand.color}33, ${brand.color}0d 60%, #f8fafc)` }}
      >
        <img src={brand.image} alt={name} loading="lazy" decoding="async" className="aspect-square w-[38%] rounded-[22%] object-cover shadow-xl shadow-slate-900/15" />
      </div>
    );
  }
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br from-brand-500 to-fuchsia-500 text-3xl font-bold text-white ${className}`}>
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export type CardProduct = {
  id: number;
  name: string;
  slug: string;
  image: string | null;
  price: number;
  compareAtPrice: number | null;
  durationDays: number | null;
  screenInfo: string | null;
  soldCount: number;
  stock: number;
};

function DefaultProductCard({ p }: { p: CardProduct }) {
  const out = p.stock <= 0;
  const low = !out && p.stock <= 3;
  const discount = p.compareAtPrice && p.compareAtPrice > p.price ? Math.round((1 - p.price / p.compareAtPrice) * 100) : 0;
  const tilt = useTilt<HTMLAnchorElement>(6);
  // ช่วงคริสต์มาส: ป้ายมุมการ์ดเลื่อนเข้าให้พ้นโบว์และพวงที่ห้อยข้าง
  const badgeL = XMAS ? "left-6 top-9" : "left-2 top-2";
  const badgeR = XMAS ? "right-6 top-9" : "right-2 top-2";
  const card = (
    <Link
      ref={tilt}
      to={`/p/${p.slug}`}
      prefetch="intent"
      className={`tilt shine group flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm hover:shadow-xl hover:shadow-brand-900/10 ${XMAS ? "xmas-card" : ""} ${out ? "opacity-60" : ""}`}
    >
      <div className="relative aspect-[4/3] overflow-hidden">
        <ProductImage src={p.image} name={p.name} className="h-full w-full transition duration-500 group-hover:scale-105" />
        {discount > 0 && (
          <span className={`badge absolute ${badgeL} bg-gradient-to-r from-rose-500 to-orange-500 px-2.5 font-bold text-white shadow-md`}>-{discount}%</span>
        )}
        {XMAS && !out && <Ornament name="bauble-snow" className="xmas-hang" />}
        {out && <span className={`badge absolute ${badgeR} bg-slate-900/80 text-white backdrop-blur`}>สินค้าหมด</span>}
        {low && <span className={`badge absolute ${badgeR} bg-amber-400 font-semibold text-amber-950 shadow`}>ใกล้หมด</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">{p.name}</h3>
        {(p.durationDays || p.screenInfo) && (
          <p className="line-clamp-1 text-xs text-slate-500">
            {[p.durationDays ? `${p.durationDays} วัน` : null, p.screenInfo].filter(Boolean).join(" · ")}
          </p>
        )}
        <div className="mt-auto pt-2">
          <Price price={p.price} compareAt={p.compareAtPrice} className="text-base" />
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className={low ? "font-semibold text-amber-600" : ""}>เหลือ {p.stock}</span>
            <span>ขายแล้ว {p.soldCount}</span>
          </div>
          {p.stock > 0 && (
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500"
                style={{ width: `${Math.max(8, Math.min(100, (p.soldCount / Math.max(1, p.soldCount + p.stock)) * 100))}%` }}
              />
            </div>
          )}
        </div>
      </div>
    </Link>
  );
  if (!XMAS) return card;
  // พวงมาลัยสนพาดขอบบนการ์ด (ภาพ SVG ใช้ร่วมกันทุกใบ → โหลดครั้งเดียว)
  return (
    <div className="relative">
      {card}
      <img
        src="/xmas/garland-card.svg"
        alt=""
        aria-hidden
        width={320}
        height={64}
        decoding="async"
        draggable={false}
        className="pointer-events-none absolute -left-[4%] -top-3 z-10 h-auto w-[108%] max-w-none select-none"
      />
    </div>
  );
}

export function Alert({ kind = "info", children }: { kind?: "info" | "error" | "success" | "warn"; children: React.ReactNode }) {
  const styles = {
    info: "bg-sky-50 text-sky-800 border-sky-200",
    error: "bg-rose-50 text-rose-800 border-rose-200",
    success: "bg-emerald-50 text-emerald-800 border-emerald-200",
    warn: "bg-amber-50 text-amber-800 border-amber-200",
  }[kind];
  return <div className={`rounded-xl border px-4 py-3 text-sm ${styles}`}>{children}</div>;
}

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string; callback?: (t: string) => void; "expired-callback"?: () => void }) => string;
      remove: (id: string) => void;
    };
  }
}

/** Cloudflare Turnstile (กันบอท) — ส่งค่าในฟิลด์ cf-turnstile-response */
export function Turnstile({ siteKey }: { siteKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [token, setToken] = useState("");
  useEffect(() => {
    if (!siteKey) return;
    let id: string | undefined;
    let cancelled = false;
    const mount = () => {
      if (cancelled || !ref.current || !window.turnstile) return;
      id = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        callback: setToken,
        "expired-callback": () => setToken(""),
      });
    };
    if (window.turnstile) mount();
    else {
      let s = document.querySelector<HTMLScriptElement>("script[data-turnstile]");
      if (!s) {
        s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        s.async = true;
        s.dataset.turnstile = "1";
        document.head.appendChild(s);
      }
      s.addEventListener("load", mount);
    }
    return () => {
      cancelled = true;
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [siteKey]);
  return (
    <>
      <div ref={ref} className="min-h-[65px]" />
      <input type="hidden" name="cf-turnstile-response" value={token} />
    </>
  );
}

export function Countdown({ until, onDone }: { until: number; onDone?: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, until - Date.now()));
  useEffect(() => {
    const t = setInterval(() => {
      const l = Math.max(0, until - Date.now());
      setLeft(l);
      if (l === 0) {
        clearInterval(t);
        onDone?.();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [until, onDone]);
  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  return (
    <span className="tabular-nums" suppressHydrationWarning>
      {String(m).padStart(2, "0")}:{String(s).padStart(2, "0")}
    </span>
  );
}

export function formatDate(ms: number | null | undefined, withTime = false) {
  if (!ms) return "-";
  return new Date(ms).toLocaleString("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export const ORDER_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "รอชำระเงิน", cls: "bg-amber-100 text-amber-800" },
  reviewing: { label: "รอตรวจสอบ", cls: "bg-sky-100 text-sky-800" },
  paid: { label: "สำเร็จ", cls: "bg-emerald-100 text-emerald-800" },
  expired: { label: "หมดเวลา", cls: "bg-slate-200 text-slate-600" },
  cancelled: { label: "ยกเลิก", cls: "bg-rose-100 text-rose-700" },
};

export function StatusBadge({ status }: { status: string }) {
  const s = ORDER_STATUS[status] ?? { label: status, cls: "bg-slate-100" };
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const s = TICKET_STATUS[status];
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

/** รูปโปรไฟล์ลูกค้า — ไม่มีรูปใช้ตัวอักษรแรก */
export function Avatar({ name, email, url, className = "h-8 w-8" }: { name: string; email: string; url: string | null; className?: string }) {
  if (url) return <img src={url} alt="" referrerPolicy="no-referrer" className={`shrink-0 rounded-full object-cover ${className}`} />;
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-fuchsia-500 text-sm font-bold text-white ${className}`} aria-hidden="true">
      {(name || email).slice(0, 1).toUpperCase()}
    </span>
  );
}

/** ปุ่ม "ดำเนินการต่อด้วย Google" (โลโก้สีตามแบรนด์ Google) */
export function GoogleButton({ next, label = "ดำเนินการต่อด้วย Google" }: { next?: string; label?: string }) {
  return (
    <a href={`/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="btn-outline w-full">
      <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      {label}
    </a>
  );
}

/** การ์ดสินค้า (หน้าแรก + รายการสินค้า) — ร้านแทนได้ด้วย shops/<SHOP>/product-card.tsx */
export const ProductCard = shopUI("product-card", DefaultProductCard);
export type ProductCardProps = { p: CardProduct };
