import { Form, Link, data, useNavigation } from "react-router";
import type { Route } from "./+types/customer";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { destroyAllCustomerSessions, requireAdmin } from "~/lib/auth.server";
import { formatBaht } from "~/lib/money";
import { can } from "~/lib/permissions";
import { TICKET_TOPICS } from "~/lib/tickets";
import { Alert, Avatar, StatusBadge, TicketStatusBadge, formatDate } from "~/components/ui";

async function loadCustomer(id: number) {
  const [c] = await getDb().select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!c) throw data("ไม่พบลูกค้า", { status: 404 });
  return c;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "customers:view");
  const c = await loadCustomer(Number(params.id));
  const db = getDb();
  const [orders, tickets] = await Promise.all([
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
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "customers:edit");
  const c = await loadCustomer(Number(params.id));
  const intent = (await request.formData()).get("intent");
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
  const { customer: c, orders, tickets, canEdit } = loaderData;
  const busy = useNavigation().state === "submitting";
  return (
    <div className="space-y-4">
      <Link to="/admin/customers" className="text-sm text-slate-500">← ลูกค้าทั้งหมด</Link>
      {actionData && "ok" in actionData && <Alert kind="success">{actionData.ok}</Alert>}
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
          <Form method="post">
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
