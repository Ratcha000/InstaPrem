import { Link } from "react-router";
import { pageList } from "~/lib/pagination";

/** ปุ่มเลขหน้า ‹ 1 … 4 5 6 … 20 › — `href(p)` คืนลิงก์ของหน้า p (คง query อื่นไว้เอง) */
export function Pagination({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  const btn = "flex h-10 min-w-10 items-center justify-center rounded-xl px-3 text-sm";
  return (
    <nav aria-label="เลือกหน้า" className="mt-6 flex flex-wrap items-center justify-center gap-1">
      {page > 1 ? (
        <Link to={href(page - 1)} className={`${btn} border border-slate-200 bg-white hover:border-brand-400`} aria-label="หน้าก่อนหน้า">
          ‹
        </Link>
      ) : (
        <span className={`${btn} border border-slate-100 text-slate-300`} aria-hidden>
          ‹
        </span>
      )}
      {pageList(page, pages).map((p, i) =>
        p === "…" ? (
          <span key={`gap${i}`} className="px-1 text-slate-400">
            …
          </span>
        ) : (
          <Link
            key={p}
            to={href(p)}
            aria-current={p === page ? "page" : undefined}
            className={`${btn} ${p === page ? "bg-brand-600 font-semibold text-white" : "border border-slate-200 bg-white hover:border-brand-400"}`}
          >
            {p}
          </Link>
        ),
      )}
      {page < pages ? (
        <Link to={href(page + 1)} className={`${btn} border border-slate-200 bg-white hover:border-brand-400`} aria-label="หน้าถัดไป">
          ›
        </Link>
      ) : (
        <span className={`${btn} border border-slate-100 text-slate-300`} aria-hidden>
          ›
        </span>
      )}
      <span className="w-full pt-1 text-center text-xs text-slate-500">
        หน้า {page} จาก {pages}
      </span>
    </nav>
  );
}
