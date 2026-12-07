import { Form, Link, data, useNavigation } from "react-router";
import type { Route } from "./+types/customer";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { destroyAllCustomerSessions, requireAdmin } from "~/lib/auth.server";
import { createResetToken } from "~/lib/customer.server";
import { formatBaht } from "~/lib/money";
import { customerStats } from "~/lib/reports.server";
import { can } from "~/lib/permissions";
import { TICKET_TOPICS } from "~/lib/tickets";
import { Alert, Avatar, CopyButton, StatusBadge, TicketStatusBadge, formatDate } from "~/components/ui";

async function loadCustomer(id: number) {
  const [c] = await getDb().select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!c) throw data("ไม่พบลูกค้า", { status: 404 });
  return c;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "customers:view");
  const c = await loadCustomer(Number(params.id));
  const db = getDb();
  const [orders, tickets, stats] = await Promise.all([
    can(admin, "orders:view")
      ? db
          .select({ id: schema.orders.id, code: schema.orders.code, status: schema.orders.status, total: schema.orders.total, createdAt: schema.orders.createdAt })
          .from(schema.orders)
          .where(eq(schema.orders.customerId, c.id))
          .orderBy(desc(schema.orders.id))
          .limit(100)
      : Promise.resolve(null),
    can(admin, "tickets:view")
      ? db
          .select({ id: schema.tickets.id, code: schema.tickets.code, productName: schema.tickets.productName, topic: schema.tickets.topic, status: schema.tickets.status, createdAt: schema.tickets.createdAt })
          .from(schema.tickets)
          .where(eq(schema.tickets.customerId, c.id))
          .orderBy(desc(schema.tickets.id))
          .limit(100)
      : Promise.resolve(null),
    can(admin, "orders:view") ? customerStats(c.id) : Promise.resolve(null),
  ]);
  return {
    canEdit: can(admin, "customers:edit"),
    customer: {
      id: c.id,
      email: c.email,
      name: c.name,
      avatarUrl: c.avatarUrl,
      isActive: c.isActive,
      verified: !!c.emailVerifiedAt,
      google: !!c.googleSub,
      hasPassword: !!c.passwordHash,
      lastLoginAt: c.lastLoginAt,
      createdAt: c.createdAt,
    },
    orders,
    tickets,
    stats,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "customers:edit");
  const c = await loadCustomer(Number(params.id));
  const intent = (await request.formData()).get("intent");
  if (intent === "reset-link") {
    if (!c.isActive) return data({ error: "บัญชีถูกระงับอยู่ เปิดใช้ก่อนจึงจะสร้างลิงก์ได้" }, { status: 400 });
    const link = `${new URL(request.url).origin}/reset/${await createResetToken(c.email)}`;
    await audit(admin, request, { action: "reset", entity: "customer", entityId: c.id, summary: `สร้างลิงก์ตั้งรหัสผ่านใหม่ให้ ${c.email}` });
    return { ok: "สร้างลิงก์แล้ว — คัดลอกส่งให้ลูกค้าทาง", link };
  }
  if (intent !== "toggle") return data({ error: "ทำรายการไม่ได้" }, { status: 400 });
  const isActive = !c.isActive;
  await getDb().update(schema.customers).set({ isActive }).where(eq(schema.customers.id, c.id));
  if (!isActive) await destroyAllCustomerSessions(c.id);
  await audit(admin, request, {
    action: isActive ? "enable" : "disable",
    entity: "customer",
    entityId: c.id,
    summary: `${isActive ? "เปิดใช้" : "ระงับ"}บัญชีลูกค้า ${c.email}`,
    before: { isActive: c.isActive },
    after: { isActive },
  });
  return { ok: isActive ? "เปิดใช้บัญชีแล้ว" : "ระงับบัญชีและออกจากระบบทุกอุปกรณ์แล้ว" };
}

export default function AdminCustomer({ loaderData, actionData }: Route.ComponentProps) {
  const { customer: c, orders, tickets, canEdit, stats } = loaderData;
  const busy = useNavigation().state === "submitting";
  return (
    <div className="space-y-4">
      <Link to="/admin/customers" className="text-sm text-slate-500">← ลูกค้าทั้งหมด</Link>
      {actionData && "ok" in actionData && <Alert kind="success">{actionData.ok}</Alert>}
      {actionData && "link" in actionData && actionData.link && (
        <div className="card space-y-2 p-4">
          <div className="flex items-center gap-2">
            <code className="flex-1 break-all rounded-lg bg-slate-50 p-2 text-xs">{actionData.link}</code>
            <CopyButton value={actionData.link} />
          </div>
          <p className="text-xs text-slate-500">
            ใช้ได้ครั้งเดียวภายใน 24 ชม. · ใครมีลิงก์ก็ตั้งรหัสบัญชีนี้ได้ ส่งให้เฉพาะเจ้าของบัญชี (ตรวจสอบตัวตนก่อน เช่น ถามเลขออเดอร์)
          </p>
        </div>
      )}
      {actionData && "error" in actionData && <Alert kind="error">{actionData.error}</Alert>}

      <section className="card flex flex-wrap items-center gap-4 p-4">
        <Avatar name={c.name} email={c.email} url={c.avatarUrl} className="h-14 w-14" />
        <div className="min-w-0 flex-1 text-sm">
          <div className="text-lg font-bold">{c.name || "-"}</div>
          <div className="text-slate-600">{c.email}</div>
          <div className="text-xs text-slate-500">
            สมัคร {formatDate(c.createdAt, true)} · เข้าล่าสุด {formatDate(c.lastLoginAt, true)}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            {c.isActive ? <span className="badge bg-emerald-100 text-emerald-800">ใช้งานอยู่</span> : <span className="badge bg-rose-100 text-rose-700">ระงับ</span>}
            {!c.verified && <span className="badge bg-amber-100 text-amber-800">ยังไม่ยืนยันอีเมล</span>}
            {c.google && <span className="badge bg-slate-100 text-slate-600">Google</span>}
            {c.hasPassword && <span className="badge bg-slate-100 text-slate-600">รหัสผ่าน</span>}
          </div>
        </div>
        {canEdit && (
          <Form method="post" className="flex flex-wrap gap-2">
            {c.isActive && (
              <button name="intent" value="reset-link" className="btn-outline" disabled={busy}>
                สร้างลิงก์ตั้งรหัสผ่านใหม่
              </button>
            )}
            <button
              name="intent"
              value="toggle"
              className={c.isActive ? "btn-outline text-rose-600" : "btn-primary"}
              disabled={busy}
              onClick={(e) => { if (!confirm(c.isActive ? "ระงับบัญชีนี้?" : "เปิดใช้บัญชีนี้?")) e.preventDefault(); }}
            >
              {c.isActive ? "ระงับบัญชี" : "เปิดใช้บัญชี"}
            </button>
          </Form>
        )}
      </section>

      {stats && <PurchaseSummary stats={stats} ticketCount={tickets?.length ?? null} />}

      {orders && (
        <section className="card p-4">
          <h2 className="mb-2 font-semibold">คำสั่งซื้อ ({orders.length})</h2>
          {!orders.length && <p className="text-sm text-slate-500">ยังไม่มีคำสั่งซื้อ</p>}
          <ul className="divide-y divide-slate-100 text-sm">
            {orders.map((o) => (
              <li key={o.id}>
                <Link to={`/admin/orders/${o.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-brand-700">
                  <span><b>{o.code}</b> <span className="text-xs text-slate-500">{formatDate(o.createdAt, true)}</span></span>
                  <span className="flex items-center gap-2">{formatBaht(o.total)} <StatusBadge status={o.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tickets && (
        <section className="card p-4">
          <h2 className="mb-2 font-semibold">เรื่องแจ้งปัญหา ({tickets.length})</h2>
          {!tickets.length && <p className="text-sm text-slate-500">ไม่มี</p>}
          <ul className="divide-y divide-slate-100 text-sm">
            {tickets.map((t) => (
              <li key={t.id}>
                <Link to={`/admin/tickets/${t.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-brand-700">
                  <span className="min-w-0">
                    <b>{t.code}</b> {t.productName}
                    <span className="block text-xs text-slate-500">{TICKET_TOPICS[t.topic]} · {formatDate(t.createdAt, true)}</span>
                  </span>
                  <TicketStatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

type Stats = Awaited<ReturnType<typeof customerStats>>;

/** สรุปการซื้อ: ยอดรวม / จำนวนครั้ง / ชิ้น / เฉลี่ย + สินค้าที่ซื้อบ่อยสุด */
function PurchaseSummary({ stats: s, ticketCount }: { stats: Stats; ticketCount: number | null }) {
  const maxQty = Math.max(1, ...s.top.map((t) => t.qty));
  const days = s.firstAt && s.lastAt ? Math.floor((s.lastAt - s.firstAt) / 86_400_000) : 0;
  return (
    <section className="card space-y-4 p-4">
      <h2 className="font-semibold">สรุปการซื้อ</h2>
      {s.orders === 0 ? (
        <p className="text-sm text-slate-500">ยังไม่มีคำสั่งซื้อที่ชำระแล้ว</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile label="ยอดซื้อรวม" value={formatBaht(s.spent)} />
            <Tile label="ซื้อทั้งหมด" value={`${s.orders} ครั้ง`} sub={`${s.items} ชิ้น`} />
            <Tile label="เฉลี่ยต่อครั้ง" value={formatBaht(s.avgOrder)} />
            <Tile
              label="ซื้อล่าสุด"
              value={formatDate(s.lastAt)}
              sub={s.orders === 1 ? "ซื้อครั้งเดียว" : days >= 1 ? `ครั้งแรก ${formatDate(s.firstAt)} (${days} วันก่อนหน้า)` : "ทุกครั้งซื้อในวันเดียวกัน"}
            />
          </div>
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">สินค้าที่ซื้อบ่อยสุด</h3>
              {ticketCount != null && ticketCount > 0 && (
                <span className="text-xs text-slate-500">แจ้งปัญหา {ticketCount} เรื่อง จาก {s.items} ชิ้น</span>
              )}
            </div>
            <ol className="space-y-2.5 text-sm">
              {s.top.map((t, i) => (
                <li key={t.id}>
                  <div className="flex items-center gap-2">
                    <span className="w-5 text-right text-xs font-bold text-slate-500">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {t.name}
                      {i === 0 && s.top.length > 1 && <span className="badge ml-1 bg-brand-100 text-brand-800">ซื้อบ่อยสุด</span>}
                    </span>
                    <span className="tabular-nums text-slate-500">{t.qty} ชิ้น · {t.times} ครั้ง</span>
                    <span className="w-20 text-right font-semibold tabular-nums">{formatBaht(t.revenue)}</span>
                  </div>
                  <div className="ml-7 mt-1 h-1.5 rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-brand-600" style={{ width: `${(t.qty / maxQty) * 100}%` }} />
                  </div>
                  <div className="ml-7 mt-0.5 text-xs text-slate-400">ล่าสุด {formatDate(t.lastAt)}</div>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </section>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-0.5 text-lg font-bold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}
