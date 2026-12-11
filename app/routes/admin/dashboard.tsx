import { Form, Link, useSearchParams, useSubmit } from "react-router";
import type { Route } from "./+types/dashboard";
import { rawDb } from "~/db/client.server";
import { requireAdmin } from "~/lib/auth.server";
import { compactBaht, formatBaht } from "~/lib/money";
import { can } from "~/lib/permissions";
import { monthLabel } from "~/lib/dates";
import { currentMonth, dailySales, monthRange, monthlySales, salesMonths, salesSummary, topCustomers, topProducts } from "~/lib/reports.server";
import { getSettings } from "~/lib/settings.server";
import { getShopStatus, getStorageUsage } from "~/lib/control.server";
import { sellableWhere, unsellableSummary } from "~/lib/orders.server";
import { BarChart } from "~/components/bar-chart";
import { Icon } from "~/components/icons";

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request);
  const sp = new URL(request.url).searchParams;
  const settings = await getSettings();
  const db = rawDb();
  const finance = can(admin, "finance:view");
  const range = sp.get("range") === "monthly" ? "monthly" : "daily";
  const month = monthRange(sp.get("month") ?? "") ? sp.get("month")! : currentMonth();

  const [counts, lowStock, financeData, unsellable] = await Promise.all([
    can(admin, "orders:view")
      ? db
          .prepare(`SELECT COUNT(CASE WHEN status='reviewing' THEN 1 END) AS reviewing, COUNT(CASE WHEN status='pending' THEN 1 END) AS pending FROM orders`)
          .first<{ reviewing: number; pending: number }>()
      : null,
    can(admin, "products:view")
      ? db
          .prepare(
            `SELECT p.id, p.name, COUNT(s.id) AS stock FROM products p
             LEFT JOIN stock_items s ON s.product_id = p.id AND ${sellableWhere("s", "?2")}
             WHERE p.is_active = 1 GROUP BY p.id HAVING stock <= ?1 ORDER BY stock ASC LIMIT 10`,
          )
          .bind(settings.lowStockThreshold, Date.now())
          .all<{ id: number; name: string; stock: number }>()
          .then((r) => r.results)
      : null,
    finance
      ? Promise.all([
          salesSummary(),
          range === "monthly" ? monthlySales(12) : dailySales(30),
          topProducts(month, 10),
          salesMonths(),
          can(admin, "customers:view") ? topCustomers(month, 10) : Promise.resolve(null),
        ]).then(([summary, series, top, months, customers]) => ({ summary, series, top, months, customers }))
      : null,
    can(admin, "products:view") ? unsellableSummary() : null,
  ]);
  const plan = can(admin, "settings:view") ? await planUsage() : null;

  return {
    counts,
    lowStock,
    unsellable,
    finance: financeData,
    range,
    month,
    plan,
    needsSetup: can(admin, "settings:edit") && !settings.promptpayId && !settings.bankAccountNumber,
  };
}

/** การใช้งานแพ็กเกจจาก Worker กลาง (null = ร้านนี้ไม่ได้เชื่อมต่อระบบกลาง) */
async function planUsage() {
  const status = await getShopStatus();
  if (!status) return null;
  const local = await getStorageUsage(); // ยอดในร้านสดกว่ายอดที่รายงานไปทุก 5 นาที
  return {
    plan: status.plan,
    status: status.status,
    expiresAt: status.expiresAt,
    slipUsed: status.slip.used,
    slipLimit: status.slip.limit,
    storageUsed: local.bytes,
    storageLimit: status.storage.limitBytes,
  };
}

function Meter({ label, used, limit, format }: { label: string; used: number; limit: number; format: (n: number) => string }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const tone = pct >= 90 ? "bg-red-500" : pct >= 75 ? "bg-amber-500" : "bg-brand-500";
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span className="text-slate-600">{label}</span>
        <span className="tabular-nums font-medium">
          {format(used)} / {limit > 0 ? format(limit) : "ไม่จำกัด"}
        </span>
      </div>
      {limit > 0 && (
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, to }: { label: string; value: string; sub?: string; to?: string }) {
  const body = (
    <>
      <div className="text-xs text-slate-500 md:text-sm">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums md:text-2xl">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </>
  );
  return to ? <Link to={to} className="card p-4 hover:border-brand-500">{body}</Link> : <div className="card p-4">{body}</div>;
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
  const { counts, lowStock, unsellable, finance, range, month, needsSetup, plan } = loaderData;
  const [sp] = useSearchParams();
  const submit = useSubmit();
  const withParam = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    n.set(k, v);
    return `?${n}`;
  };
  const maxQty = Math.max(1, ...(finance?.top.map((t) => t.qty) ?? [1]));

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold md:text-2xl">แดชบอร์ด</h1>
      {needsSetup && (
        <Link to="/admin/settings" className="block rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <Icon name="alert" className="mr-1 inline h-4 w-4 align-[-3px]" />ยังไม่ได้ตั้งค่าช่องทางรับเงิน — แตะเพื่อตั้งค่าพร้อมเพย์/บัญชีธนาคาร
        </Link>
      )}

      {plan && (
        <section className="card space-y-3 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">การใช้งานแพ็กเกจ <span className="text-sm font-normal text-slate-500">({plan.plan})</span></h2>
            <span className={`text-xs ${plan.status === "suspended" || (plan.expiresAt && plan.expiresAt < Date.now()) ? "text-red-600" : "text-slate-500"}`}>
              {plan.status === "suspended"
                ? "ถูกระงับ — ติดต่อผู้ดูแลระบบ"
                : plan.expiresAt
                  ? `${plan.expiresAt < Date.now() ? "หมดอายุแล้วเมื่อ" : "หมดอายุ"} ${new Date(plan.expiresAt).toLocaleDateString("th-TH", { dateStyle: "medium" })}`
                  : "ไม่มีวันหมดอายุ"}
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Meter label="เช็คสลิปเดือนนี้" used={plan.slipUsed} limit={plan.slipLimit} format={(n) => `${n.toLocaleString()} ครั้ง`} />
            <Meter label="พื้นที่เก็บรูป" used={plan.storageUsed} limit={plan.storageLimit} format={(n) => `${(n / 1024 / 1024).toFixed(1)} MB`} />
          </div>
          {plan.slipLimit > 0 && plan.slipUsed >= plan.slipLimit && (
            <p className="text-sm text-red-600">โควตาเช็คสลิปหมดแล้ว สลิปใหม่จะเข้าคิว "รอตรวจสลิป" ให้ตรวจเอง — ติดต่อผู้ดูแลระบบเพื่อเติมโควตา</p>
          )}
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {finance && (
          <>
            <Stat label="ยอดขายวันนี้" value={formatBaht(finance.summary.today)} sub={`${finance.summary.todayOrders} ออเดอร์`} />
            <Stat label="ยอดขายเดือนนี้" value={formatBaht(finance.summary.month)} sub={`${finance.summary.monthOrders} ออเดอร์`} />
          </>
        )}
        {counts && (
          <>
            <Stat label="รอตรวจสลิป" value={String(counts.reviewing)} sub="แตะเพื่อตรวจ" to="/admin/orders?status=reviewing" />
            <Stat label="รอชำระเงิน" value={String(counts.pending)} to="/admin/orders?status=pending" />
          </>
        )}
      </div>

      {finance && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
              {[["daily", "30 วันล่าสุด"], ["monthly", "12 เดือน"]].map(([k, l]) => (
                <Link key={k} to={withParam("range", k)} preventScrollReset replace
                  className={`rounded-lg px-3 py-1.5 ${range === k ? "bg-brand-600 font-semibold text-white" : "text-slate-600"}`}>{l}</Link>
              ))}
            </div>
            <a href="/admin/export/orders.csv" className="btn-outline min-h-9 text-xs" download><Icon name="download" className="h-4 w-4" /> ส่งออกออเดอร์ (CSV)</a>
          </div>
          <BarChart
            title={range === "monthly" ? "ยอดขายรายเดือน" : "ยอดขายรายวัน"}
            bars={finance.series.map((p) => ({ key: p.key, label: p.label, value: p.total, detail: `${p.orders} ออเดอร์` }))}
            format={formatBaht}
            compact={compactBaht}
          />
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {finance && (
          <section className="card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-semibold">สินค้าขายดี</h2>
              <Form onChange={(e) => submit(e.currentTarget, { preventScrollReset: true, replace: true })}>
                {range !== "daily" && <input type="hidden" name="range" value={range} />}
                <select name="month" defaultValue={month} className="input min-h-9 w-auto py-1" aria-label="เลือกเดือน">
                  {finance.months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
                </select>
              </Form>
            </div>
            {finance.top.length === 0 && <p className="text-sm text-slate-500">ยังไม่มียอดขายในเดือนนี้</p>}
            <ol className="space-y-3 text-sm">
              {finance.top.map((t, i) => (
                <li key={t.id}>
                  <div className="flex items-center gap-2">
                    <span className="w-5 text-right text-xs font-bold text-slate-500">{i + 1}</span>
                    <span className="flex-1 truncate">{t.name}</span>
                    <span className="tabular-nums text-slate-500">{t.qty} ชิ้น</span>
                    <span className="w-20 text-right font-semibold tabular-nums">{formatBaht(t.revenue)}</span>
                  </div>
                  <div className="ml-7 mt-1 h-1.5 rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-brand-600" style={{ width: `${(t.qty / maxQty) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}
        {finance?.customers && (
          <section className="card p-4">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="font-semibold">ลูกค้าซื้อมากสุด</h2>
              <span className="text-xs text-slate-500">{monthLabel(month)}</span>
            </div>
            {finance.customers.length === 0 && <p className="text-sm text-slate-500">ยังไม่มีลูกค้าสมาชิกซื้อในเดือนนี้</p>}
            <ol className="divide-y divide-slate-100 text-sm">
              {finance.customers.map((c, i) => (
                <li key={c.id}>
                  <Link to={`/admin/customers/${c.id}`} className="flex items-center gap-2 py-2 hover:text-brand-700">
                    <span className="w-5 text-right text-xs font-bold text-slate-500">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{c.name || c.email}</div>
                      <div className="truncate text-xs text-slate-500">
                        {c.orders} ครั้ง · {c.items} ชิ้น{c.favorite ? ` · ซื้อบ่อย: ${c.favorite}` : ""}
                      </div>
                    </div>
                    <span className="font-semibold tabular-nums">{formatBaht(c.spent)}</span>
                  </Link>
                </li>
              ))}
            </ol>
            <Link to="/admin/customers?sort=spent" className="mt-2 block text-right text-xs font-medium text-brand-700 hover:underline">
              ดูลูกค้าทั้งหมด (เรียงตามยอดซื้อ) →
            </Link>
          </section>
        )}
        {lowStock && (
          <section className="card p-4">
            <h2 className="mb-3 font-semibold">สต็อกใกล้หมด</h2>
            {lowStock.length === 0 && <p className="text-sm text-slate-500">สต็อกเพียงพอทุกรายการ</p>}
            <ul className="space-y-2 text-sm">
              {lowStock.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">{p.name}</span>
                  <Link to={`/admin/products/${p.id}/stock`} className={`badge ${p.stock === 0 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>
                    เหลือ {p.stock} · เติม
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {unsellable && unsellable.length > 0 && (
          <section className="card border-amber-200 p-4">
            <h2 className="font-semibold">สต็อกอายุไม่พอขาย</h2>
            <p className="mb-3 text-xs text-slate-500">
              ระบบไม่แจกชิ้นที่อายุเหลือน้อยกว่าจำนวนวันของสินค้า (ลูกค้าต้องได้ครบตามที่จ่าย) — ย้ายไปขายเป็นสินค้าระยะสั้นกว่า หรือปิดทิ้ง
            </p>
            <ul className="space-y-2 text-sm">
              {unsellable.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">{p.name}</span>
                  <Link to={`/admin/products/${p.id}/stock?status=short`} className="badge shrink-0 bg-amber-100 text-amber-800">
                    {p.n} ชิ้น{p.expired ? ` (หมดอายุแล้ว ${p.expired})` : ""} · ดู
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {!finance && !counts && !lowStock && <p className="text-slate-500">ยินดีต้อนรับ — คุณยังไม่มีสิทธิ์ดูข้อมูลส่วนใด ติดต่อ Master เพื่อขอสิทธิ์</p>}
    </div>
  );
}
