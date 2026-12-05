import { useState } from "react";

export type Bar = { key: string; label: string; value: number; detail?: string };

/** ปัดค่าสูงสุดของแกนให้เป็นเลขกลมๆ */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/**
 * กราฟแท่งชุดเดียว (สีเดียว ไม่ต้องมี legend — หัวข้อกราฟบอกแล้ว)
 * แท่งกว้างไม่เกิน 24px, ปลายมน 4px, ช่องว่าง 2px, hover/แตะเพื่อดูค่า, มีมุมมองตาราง
 */
export function BarChart({
  title,
  bars,
  format,
  compact,
}: {
  title: string;
  bars: Bar[];
  format: (v: number) => string;
  compact: (v: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...bars.map((b) => b.value), 0));
  const peak = bars.reduce((best, b, i) => (b.value > (bars[best]?.value ?? -1) ? i : best), 0);
  const ticks = [max, max / 2, 0];
  const labelEvery = Math.ceil(bars.length / 8);

  return (
    <figure className="card p-4">
      <figcaption className="mb-3 font-semibold">{title}</figcaption>
      <div className="flex gap-2">
        {/* แกน Y */}
        <div className="flex h-48 flex-col justify-between pb-0 text-right text-[11px] tabular-nums text-slate-500">
          {ticks.map((t) => <span key={t} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">{compact(t)}</span>)}
        </div>
        <div className="relative min-w-0 flex-1">
          {/* เส้นกริด */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex h-48 flex-col justify-between">
            {ticks.map((t) => <div key={t} className="h-px bg-slate-100" />)}
          </div>
          <div className="relative flex h-48 items-end gap-[2px]" onMouseLeave={() => setActive(null)}>
            {bars.map((b, i) => {
              const h = (b.value / max) * 100;
              const isActive = active === i;
              return (
                <button
                  type="button"
                  key={b.key}
                  className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onClick={() => setActive(isActive ? null : i)}
                  aria-label={`${b.label}: ${format(b.value)}`}
                >
                  <span
                    className={`block w-full max-w-6 rounded-t-[4px] transition-colors ${isActive ? "bg-brand-700" : "bg-brand-600"}`}
                    style={{ height: `${b.value > 0 ? Math.max(h, 1) : 0}%` }}
                  />
                  {i === peak && b.value > 0 && active == null && (
                    <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold text-slate-700" style={{ bottom: `calc(${h}% + 4px)` }}>
                      {compact(b.value)}
                    </span>
                  )}
                  {isActive && (
                    <span
                      className={`pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-left text-xs text-white shadow-lg ${
                        i < bars.length / 3 ? "left-0" : i > (bars.length * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2"
                      }`}
                      style={{ bottom: `calc(${h}% + 4px)`, marginBottom: 0 }}
                    >
                      <span className="block text-slate-300">{b.label}</span>
                      <span className="block font-semibold">{format(b.value)}</span>
                      {b.detail && <span className="block text-slate-300">{b.detail}</span>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {/* แกน X */}
          <div className="mt-1 flex gap-[2px] border-t border-slate-200 pt-1">
            {bars.map((b, i) => (
              <span key={b.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-[10px] text-slate-500">
                {i % labelEvery === 0 ? b.label.split(" ")[0] : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-slate-500">ดูเป็นตาราง</summary>
        <table className="mt-2 w-full text-xs">
          <tbody className="divide-y divide-slate-100">
            {bars.map((b) => (
              <tr key={b.key}>
                <td className="py-1">{b.label}</td>
                <td className="py-1 text-right tabular-nums">{format(b.value)}</td>
                <td className="py-1 text-right text-slate-500">{b.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
