import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { formatBaht } from "~/lib/money";

export function imgUrl(key: string | null | undefined) {
  return key ? `/img/${key}` : null;
}

/** โลโก้หมวด (แอป) — ถ้ายังไม่อัปโหลดโลโก้ จะแสดงตัวอักษรแรกของชื่อ */
export function CategoryLogo({ icon, name, className = "h-6 w-6" }: { icon: string | null | undefined; name: string; className?: string }) {
  const url = icon?.startsWith("categories/") ? imgUrl(icon) : null;
  return url ? (
    <img src={url} alt="" loading="lazy" className={`shrink-0 rounded-md object-cover ${className}`} />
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

export function ProductImage({ src, name, className = "" }: { src: string | null; name: string; className?: string }) {
  const url = imgUrl(src);
  return url ? (
    <img src={url} alt={name} loading="lazy" decoding="async" className={`object-cover ${className}`} />
  ) : (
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

export function ProductCard({ p }: { p: CardProduct }) {
  const out = p.stock <= 0;
  const discount = p.compareAtPrice && p.compareAtPrice > p.price ? Math.round((1 - p.price / p.compareAtPrice) * 100) : 0;
  return (
    <Link
      to={`/p/${p.slug}`}
      prefetch="intent"
      className={`card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-md ${out ? "opacity-60" : ""}`}
    >
      <div className="relative aspect-[4/3] overflow-hidden">
        <ProductImage src={p.image} name={p.name} className="h-full w-full transition group-hover:scale-105" />
        {discount > 0 && <span className="badge absolute left-2 top-2 bg-rose-500 text-white">-{discount}%</span>}
        {out && <span className="badge absolute right-2 top-2 bg-slate-800 text-white">สินค้าหมด</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{p.name}</h3>
        {(p.durationDays || p.screenInfo) && (
          <p className="line-clamp-1 text-xs text-slate-500">
            {[p.durationDays ? `${p.durationDays} วัน` : null, p.screenInfo].filter(Boolean).join(" · ")}
          </p>
        )}
        <div className="mt-auto pt-1">
          <Price price={p.price} compareAt={p.compareAtPrice} />
          <div className="mt-1 flex justify-between text-[11px] text-slate-500">
            <span className={p.stock > 0 && p.stock <= 3 ? "font-medium text-amber-600" : ""}>เหลือ {p.stock}</span>
            <span>ขายแล้ว {p.soldCount}</span>
          </div>
        </div>
      </div>
    </Link>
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
