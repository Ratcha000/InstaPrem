import { useEffect, useMemo, useState } from "react";
import { Link, useFetcher, useSearchParams } from "react-router";
import type { Route } from "./+types/home";
import type { loader as itemLoader } from "./item";
import { requireCustomer } from "~/lib/auth.server";
import { formatBaht } from "~/lib/money";
import { MAX_BULK_ITEMS, TICKET_RESOLUTION, TICKET_TOPICS, isClosed } from "~/lib/tickets";
import { ordersByCustomer, purchasesByCustomer } from "~/lib/tickets.server";
import { ProductImage, StatusBadge, TicketStatusBadge, formatDate } from "~/components/ui";
import { CredentialList } from "~/components/credential";
import { Icon } from "~/components/icons";
import { XMAS, XmasEmptyArt } from "~/components/xmas";
import { Pagination } from "~/components/pagination";
import { shopUI } from "~/lib/shop-ui";

export async function loader({ request }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  const sp = new URL(request.url).searchParams;
  const page = Number(sp.get("page")) || 1;
  const catParam = sp.get("cat");
  const categoryId = catParam != null && /^\d+$/.test(catParam) ? Number(catParam) : undefined;
  const [purchases, orders] = await Promise.all([purchasesByCustomer(customer.id, { page, categoryId }), ordersByCustomer(customer.id)]);
  return { ...purchases, categoryId: categoryId ?? null, orders: orders.filter((o) => o.status !== "paid") };
}

export function meta() {
  return [{ title: "สินค้าของฉัน" }];
}

type Item = Route.ComponentProps["loaderData"]["items"][number];
type OrderGroup = {
  code: string;
  token: string;
  paidAt: number | null;
  items: Item[];
};
type DayGroup = {
  key: string;
  label: string;
  count: number;
  orders: OrderGroup[];
};

const TZ = "Asia/Bangkok";
const dayKey = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ }) : "-");
const dayLabel = (ms: number | null) =>
  ms
    ? new Date(ms).toLocaleDateString("th-TH", {
        timeZone: TZ,
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "ไม่ทราบวันที่";
const timeLabel = (ms: number | null) =>
  ms
    ? new Date(ms).toLocaleTimeString("th-TH", {
        timeZone: TZ,
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

/** วัน → ออเดอร์ → สินค้า (ข้อมูลเรียงใหม่สุดก่อนมาจาก server แล้ว) */
function groupItems(items: Item[]): DayGroup[] {
  const days: DayGroup[] = [];
  for (const i of items) {
    const key = dayKey(i.paidAt);
    let day = days.at(-1);
    if (day?.key !== key) days.push((day = { key, label: dayLabel(i.paidAt), count: 0, orders: [] }));
    let order = day.orders.at(-1);
    if (order?.code !== i.orderCode)
      day.orders.push(
        (order = {
          code: i.orderCode,
          token: i.orderToken,
          paidAt: i.paidAt,
          items: [],
        }),
      );
    order.items.push(i);
    day.count++;
  }
  return days;
}

/** แจ้งปัญหาได้ ถ้ายังไม่มีเรื่องที่เปิดค้างอยู่ */
const reportable = (i: Item) => !i.ticket || isClosed(i.ticket.status);

function AccountHome({ loaderData }: Route.ComponentProps) {
  const { items, orders, page, pages, categories, categoryId } = loaderData;
  const [sp, setSp] = useSearchParams();
  /** ลิงก์ที่คง filter เดิมไว้ (ไม่พา ?select=1 ไปด้วย — ใช้แค่เปิดโหมดเลือกตอนเข้าหน้า) */
  const href = (next: { page?: number; cat?: number | null }) => {
    const q = new URLSearchParams(sp);
    q.delete("select");
    if ("cat" in next) {
      q.delete("page");
      if (next.cat == null) q.delete("cat");
      else q.set("cat", String(next.cat));
    }
    if (next.page != null) {
      if (next.page <= 1) q.delete("page");
      else q.set("page", String(next.page));
    }
    const str = q.toString();
    return str ? `?${str}` : "?";
  };
  const allCount = categories.reduce((n, c) => n + c.n, 0);
  const days = useMemo(() => groupItems(items), [items]);
  const [selecting, setSelecting] = useState(() => sp.get("select") === "1");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [copyState, setCopyState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const full = selected.size >= MAX_BULK_ITEMS;
  const chosen = items.filter((i) => selected.has(i.id));
  const reportCount = chosen.length;

  // ข้อมูลโหลดใหม่ → ตัดชิ้นที่ไม่มีแล้ว / กำลังแจ้งปัญหาอยู่ออก
  useEffect(() => {
    setSelected((prev) => new Set(items.filter((i) => prev.has(i.id) && reportable(i)).map((i) => i.id)));
  }, [items]);

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
    setCopyState("idle");
    if (sp.has("select")) {
      const q = new URLSearchParams(sp);
      q.delete("select");
      setSp(q, { replace: true, preventScrollReset: true });
    }
  };

  const query = [...selected].map((id) => `item=${id}`).join("&");

  /** คัดลอกรหัสของชิ้นที่เลือก — ส่ง Promise เข้า ClipboardItem ทันทีที่กด เพื่อให้ Safari/iOS ยอมเขียน clipboard หลังโหลดข้อมูล */
  const copySelected = async () => {
    setCopyState("busy");
    const text = fetch(`/account/copy?${query}`, { cache: "no-store" }).then((r) => {
      if (!r.ok) throw new Error("load failed");
      return r.text();
    });
    try {
      if (typeof ClipboardItem === "undefined") throw new Error("no ClipboardItem");
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })),
        }),
      ]);
    } catch {
      try {
        await navigator.clipboard.writeText(await text);
      } catch {
        setCopyState("error");
        return;
      }
    }
    setCopyState("done");
    setTimeout(() => setCopyState((s) => (s === "done" ? "idle" : s)), 2000);
  };

  const toggle = (set: typeof setSelected, id: number) =>
    set((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleOrder = (o: OrderGroup) => {
    const ids = o.items.filter(reportable).map((i) => i.id);
    setSelected((prev) => {
      const next = new Set(prev);
      if (ids.every((id) => next.has(id))) ids.forEach((id) => next.delete(id));
      else for (const id of ids) if (next.size < MAX_BULK_ITEMS) next.add(id);
      return next;
    });
  };

  const reportUrl = `/account/tickets/new?${chosen.map((i) => `item=${i.id}`).join("&")}`;

  return (
    <div className={`space-y-6 ${selecting ? "pb-44 md:pb-28" : ""}`}>
      {orders.length > 0 && (
        <section>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
            <Icon name="receipt" className="h-4 w-4 text-amber-600" /> คำสั่งซื้อที่ยังไม่เสร็จ
          </h2>
          <ul className="space-y-2">
            {orders.map((o) => (
              <li key={o.code}>
                <Link
                  to={`/order/${o.token}`}
                  className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 transition hover:border-amber-400"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{o.code}</span>
                      <StatusBadge status={o.status} />
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">{formatDate(o.createdAt, true)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold">{formatBaht(o.total)}</div>
                    <div className="text-xs font-medium text-amber-700">ดูคำสั่งซื้อ ›</div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold">สินค้าที่ซื้อแล้ว</h2>
          </div>
          {items.length > 0 &&
            (selecting ? (
              <button type="button" onClick={stopSelecting} className="btn-outline min-h-10 shrink-0 text-sm">
                ยกเลิก
              </button>
            ) : (
              <button type="button" onClick={() => setSelecting(true)} className="btn-outline min-h-10 shrink-0 text-sm">
                <Icon name="check" className="h-4 w-4" /> เลือกหลายชิ้น
              </button>
            ))}
        </div>
        {categories.length > 1 && (
          <nav aria-label="กรองตามหมวดหมู่" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
            <CategoryChip to={href({ cat: null })} active={categoryId == null} label="ทั้งหมด" n={allCount} />
            {categories.map((c) => (
              <CategoryChip key={c.id} to={href({ cat: c.id })} active={categoryId === c.id} label={c.name} n={c.n} />
            ))}
          </nav>
        )}
        {!items.length && categoryId != null && (
          <EmptyState text="ไม่มีสินค้าในหมวดนี้">
            <Link to={href({ cat: null })} className="btn-outline">
              ดูทั้งหมด
            </Link>
          </EmptyState>
        )}
        {!items.length && categoryId == null && (
          <EmptyState text="ยังไม่มีสินค้า สินค้าที่ซื้อจะแสดงที่นี่พร้อมรหัสใช้งาน">
            <Link to="/products" className="btn-primary">
              เลือกซื้อสินค้า
            </Link>
          </EmptyState>
        )}

        <div className="space-y-6">
          {days.map((day) => (
            <div key={day.key}>
              <h3 className="sticky top-14 z-10 -mx-4 mb-2 flex items-center gap-2 bg-slate-50/95 px-4 py-2 text-xs font-semibold text-slate-600 backdrop-blur md:top-16 md:mx-0 md:px-1">
                <Icon name="history" className="h-4 w-4 text-brand-600" />
                {day.label}
                <span className="font-normal text-slate-400">· {day.count} ชิ้น</span>
              </h3>
              <div className="space-y-3">
                {day.orders.map((o) => {
                  const ids = o.items.filter(reportable).map((i) => i.id);
                  const all = ids.length > 0 && ids.every((id) => selected.has(id));
                  const some = !all && ids.some((id) => selected.has(id));
                  return (
                    <div key={o.code} className="card overflow-hidden">
                      <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/70 px-3 py-2">
                        {selecting && (
                          <label className="-m-1 flex shrink-0 cursor-pointer items-center p-1">
                            <input
                              type="checkbox"
                              aria-label={`เลือกทุกชิ้นในออเดอร์ ${o.code}`}
                              className="h-5 w-5 accent-brand-600 disabled:opacity-30"
                              checked={all}
                              ref={(el) => {
                                if (el) el.indeterminate = some;
                              }}
                              disabled={!ids.length || (full && !all && !some)}
                              onChange={() => toggleOrder(o)}
                            />
                          </label>
                        )}
                        <div className="min-w-0 flex-1 leading-tight">
                          <div className="truncate text-sm font-semibold">ออเดอร์ {o.code}</div>
                          <div className="text-xs text-slate-500">
                            {timeLabel(o.paidAt)} น. · {o.items.length} ชิ้น
                          </div>
                        </div>
                        <Link
                          to={`/order/${o.token}`}
                          className="inline-flex min-h-9 shrink-0 items-center rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50"
                        >
                          ดูออเดอร์ ›
                        </Link>
                      </div>
                      <ul className="divide-y divide-slate-100">
                        {o.items.map((i) => (
                          <ItemRow
                            key={i.id}
                            item={i}
                            selecting={selecting}
                            checked={selected.has(i.id)}
                            disabled={!reportable(i) || (full && !selected.has(i.id))}
                            onCheck={() => toggle(setSelected, i.id)}
                            open={expanded.has(i.id)}
                            onToggle={() => toggle(setExpanded, i.id)}
                          />
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {pages > 1 && <Pagination page={page} pages={pages} href={(p) => href({ page: p })} />}
      </section>

      {selecting && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 px-3 pb-3 md:bottom-0 md:pb-5">
          <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-xl backdrop-blur md:flex md:items-center md:gap-3">
            <div className="mb-2 flex items-center gap-2 text-sm md:mb-0 md:min-w-0 md:flex-1">
              <span
                className={`flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-sm font-bold ${
                  selected.size ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500"
                }`}
              >
                {selected.size}
              </span>
              <span className="min-w-0 flex-1 text-slate-600">
                {selected.size ? "ชิ้นที่เลือก" : `ยังไม่ได้เลือก (สูงสุด ${MAX_BULK_ITEMS} ชิ้น)`}
                {full && <span className="text-xs text-amber-700"> · ครบ {MAX_BULK_ITEMS} ชิ้นแล้ว</span>}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 md:flex">
              <button
                type="button"
                className="btn-outline min-h-11 text-sm"
                disabled={!selected.size || copyState === "busy"}
                onClick={copySelected}
              >
                {copyState === "busy" ? "กำลังคัดลอก…" : copyState === "done" ? "คัดลอกแล้ว ✓" : "คัดลอกรหัส"}
              </button>
              {reportCount > 0 ? (
                <Link to={reportUrl} className="btn-danger min-h-11 text-sm">
                  <Icon name="alert" className="h-4 w-4" /> แจ้งปัญหา
                </Link>
              ) : (
                <button type="button" disabled className="btn-danger min-h-11 text-sm">
                  <Icon name="alert" className="h-4 w-4" /> แจ้งปัญหา
                </button>
              )}
            </div>
            {copyState === "error" && (
              <p className="mt-2 text-xs text-rose-600 md:hidden">คัดลอกไม่สำเร็จ กรุณาลองใหม่ หรือเปิดสินค้าแล้วคัดลอกทีละชิ้น</p>
            )}
          </div>
          {copyState === "error" && (
            <p className="mx-auto mt-2 hidden max-w-3xl text-xs text-rose-600 md:block">
              คัดลอกไม่สำเร็จ กรุณาลองใหม่ หรือเปิดสินค้าแล้วคัดลอกทีละชิ้น
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function EmptyState({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-12 text-center">
      {XMAS ? (
        <XmasEmptyArt name="ginger" />
      ) : (
        <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <Icon name="box" className="h-7 w-7" />
        </span>
      )}
      <p className="mb-5 text-sm text-slate-500">{text}</p>
      {children}
    </div>
  );
}

function CategoryChip({ to, active, label, n }: { to: string; active: boolean; label: string; n: number }) {
  return (
    <Link
      to={to}
      preventScrollReset
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm ${
        active
          ? "border-brand-600 bg-brand-600 font-semibold text-white"
          : "border-slate-200 bg-white text-slate-700 hover:border-brand-400"
      }`}
    >
      {label} <span className={`text-xs ${active ? "text-white/80" : "text-slate-400"}`}>{n}</span>
    </Link>
  );
}

function ItemRow({
  item: i,
  selecting,
  checked,
  disabled,
  onCheck,
  open,
  onToggle,
}: {
  item: Item;
  selecting: boolean;
  checked: boolean;
  disabled: boolean;
  onCheck: () => void;
  open: boolean;
  onToggle: () => void;
}) {
  const expired = i.expiresAt != null && i.expiresAt < Date.now();
  const t = i.ticket;
  const pending = t && !isClosed(t.status);
  return (
    <li className={selecting && checked ? "bg-brand-50" : open ? "bg-slate-50/60" : ""}>
      <div className="flex items-center gap-2 pr-3">
        <button
          type="button"
          disabled={selecting && disabled}
          onClick={selecting ? onCheck : onToggle}
          aria-expanded={selecting ? undefined : open}
          aria-pressed={selecting ? checked : undefined}
          className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3 text-left disabled:cursor-not-allowed"
        >
          {selecting && (
            <span
              aria-hidden
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${
                checked ? "border-brand-600 bg-brand-600 text-white" : disabled ? "border-slate-200 bg-slate-100" : "border-slate-300 bg-white"
              }`}
            >
              {checked && <Icon name="check" className="h-4 w-4" />}
            </span>
          )}
          <ProductImage
            src={i.image}
            name={i.productName}
            className={`h-14 w-14 shrink-0 rounded-xl ${selecting && disabled ? "opacity-50" : ""}`}
          />
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 text-sm font-semibold leading-snug">{i.productName}</div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              {i.categoryName && <span>{i.categoryName}</span>}
              {i.expiresAt && (
                <span className={expired ? "rounded-md bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700" : ""}>
                  {i.categoryName && !expired && "· "}
                  {expired ? "หมดอายุแล้ว" : "หมดอายุ"} {formatDate(i.expiresAt)}
                </span>
              )}
            </div>
            {t && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                {pending ? (
                  <TicketStatusBadge status={t.status} />
                ) : (
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-600">
                    เคยแจ้ง {t.count} ครั้ง · {t.resolution ? TICKET_RESOLUTION[t.resolution] : "ปิดเรื่อง"}
                  </span>
                )}
                {t.unread && (
                  <span className="inline-flex items-center gap-1 font-medium text-rose-600">
                    <span className="h-2 w-2 rounded-full bg-rose-500" /> มีอัปเดตใหม่
                  </span>
                )}
              </div>
            )}
          </div>
          {selecting && pending && <span className="sr-only">กำลังแจ้งปัญหาอยู่ เลือกไม่ได้</span>}
          {!selecting && (
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
                open ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500"
              }`}
              aria-hidden
            >
              <Icon name="chevronDown" className={`h-5 w-5 transition-transform ${open ? "rotate-180" : ""}`} />
            </span>
          )}
        </button>
        {selecting && pending && t && (
          <Link
            to={`/account/tickets/${t.code}`}
            className="inline-flex min-h-9 shrink-0 items-center rounded-lg bg-amber-100 px-3 text-xs font-medium text-amber-800 hover:bg-amber-200"
          >
            ดูเรื่อง
          </Link>
        )}
      </div>
      {open && !selecting && <ItemDetail item={i} />}
    </li>
  );
}

/** รายละเอียดของชิ้นนี้เท่านั้น: รหัสบัญชี + เรื่องแจ้งปัญหาของชิ้นนี้ (โหลดเมื่อเปิดครั้งแรก) */
function ItemDetail({ item }: { item: Item }) {
  const f = useFetcher<typeof itemLoader>();
  const ticketKey = item.ticket ? `${item.ticket.code}:${item.ticket.status}` : "";
  useEffect(() => {
    f.load(`/account/items/${item.id}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, ticketKey]);

  const res = f.data;
  if (!res) {
    return <div className="mx-3 mb-3 animate-pulse rounded-xl bg-slate-100 py-8 text-center text-sm text-slate-400">กำลังโหลด…</div>;
  }
  if (!res.ok) return <div className="mx-3 mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{res.error}</div>;

  const d = res.item;
  const openTicket = d.tickets.find((t) => !isClosed(t.status));
  return (
    <div className="mx-3 mb-3 space-y-3">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2 text-xs font-semibold text-slate-500">
          <Icon name="lock" className="h-4 w-4" /> ข้อมูลสำหรับเข้าใช้งาน
        </div>
        <CredentialList credential={d.credential} screenInfo={d.screenInfo} expiresAt={d.expiresAt} />
      </div>

      {d.tickets.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="mb-2 text-xs font-semibold text-slate-500">ประวัติการแจ้งปัญหา</div>
          <ul className="space-y-1.5">
            {d.tickets.map((t) => (
              <li key={t.code}>
                <Link
                  to={`/account/tickets/${t.code}`}
                  className="flex min-h-12 items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm hover:bg-brand-50"
                >
                  {t.customerUnread && <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" aria-label="มีอัปเดตใหม่" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{TICKET_TOPICS[t.topic]}</div>
                    <div className="text-xs text-slate-500">
                      {formatDate(t.createdAt, true)}
                      {t.resolution && ` · ${TICKET_RESOLUTION[t.resolution]}`}
                    </div>
                  </div>
                  <TicketStatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {openTicket ? (
        <Link
          to={`/account/tickets/${openTicket.code}`}
          className="btn w-full bg-amber-100 text-amber-900 hover:bg-amber-200"
        >
          <Icon name="chat" className="h-4 w-4" /> ติดตามเรื่องที่แจ้งอยู่
        </Link>
      ) : (
        <Link
          to={`/account/tickets/new?item=${d.id}`}
          className="btn w-full border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
        >
          <Icon name="alert" className="h-4 w-4" /> {d.tickets.length ? "แจ้งปัญหาอีกครั้ง" : "สินค้านี้มีปัญหา? แจ้งเรา"}
        </Link>
      )}
    </div>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/account.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("account", AccountHome);
export type PageProps = Route.ComponentProps;
