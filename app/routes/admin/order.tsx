import { Form, Link, data, useNavigation } from "react-router";
import type { Route } from "./+types/order";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { can } from "~/lib/permissions";
import { formatBaht } from "~/lib/money";
import { cancelOrder, getDelivery, markPaid } from "~/lib/orders.server";
import { Alert, StatusBadge, formatDate } from "~/components/ui";

async function load(id: number) {
  const db = getDb();
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
  if (!order) throw data("ไม่พบออเดอร์", { status: 404 });
  const [items, payments] = await Promise.all([
    db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id)),
    db.select().from(schema.payments).where(eq(schema.payments.orderId, id)).orderBy(desc(schema.payments.id)),
  ]);
  return { order, items, payments };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "orders:view");
  const { order, items, payments } = await load(Number(params.id));
  const delivery = order.status === "paid" ? await getDelivery(order.id) : [];
  return {
    canEdit: can(admin, "orders:edit"),
    order,
    items,
    payments: payments.map(({ raw, ...p }) => p),
    delivery: delivery.map((d) => ({ id: d.id, productName: d.productName, email: d.credential.email })),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "orders:edit");
  const { order } = await load(Number(params.id));
  const intent = (await request.formData()).get("intent");
  if (intent === "approve" && order.status !== "paid") {
    const ok = await markPaid(order.id, new URL(request.url).origin);
    await audit(admin, request, {
      action: "approve",
      entity: "order",
      entityId: order.id,
      summary: ok ? `ยืนยันรับเงิน ${order.code}` : `ยืนยันรับเงิน ${order.code} (สต็อกไม่พอ)`,
      before: { status: order.status },
      after: { status: ok ? "paid" : "reviewing" },
    });
    return ok ? { ok: "ยืนยันการชำระเงินและส่งมอบสินค้าแล้ว" } : { error: "สต็อกไม่พอ กรุณาเติมสต็อกแล้วกดยืนยันอีกครั้ง" };
  }
  if (intent === "cancel" && order.status !== "paid") {
    await cancelOrder(order.id);
    await audit(admin, request, { action: "cancel", entity: "order", entityId: order.id, summary: `ยกเลิกออเดอร์ ${order.code}`, before: { status: order.status }, after: { status: "cancelled" } });
    return { ok: "ยกเลิกออเดอร์และคืนสต็อกแล้ว" };
  }
  return { error: "ทำรายการไม่ได้" };
}

export default function AdminOrder({ loaderData, actionData }: Route.ComponentProps) {
  const { order, items, payments, delivery, canEdit } = loaderData;
  const busy = useNavigation().state === "submitting";
  const canAct = canEdit && order.status !== "paid" && order.status !== "cancelled";

  return (
    <div className="space-y-4">
      <Link to="/admin/orders" className="text-sm text-slate-500">← ออเดอร์ทั้งหมด</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">{order.code}</h1>
        <StatusBadge status={order.status} />
      </div>
      {order.reviewNote && <Alert kind="warn">เหตุผลที่ต้องตรวจเอง: {order.reviewNote}</Alert>}
      {actionData && "ok" in actionData && <Alert kind="success">{actionData.ok}</Alert>}
      {actionData && "error" in actionData && <Alert kind="error">{actionData.error}</Alert>}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-1 p-4 text-sm">
          <h2 className="mb-2 font-semibold">ข้อมูลออเดอร์</h2>
          <div>อีเมล: <b>{order.email}</b></div>
          <div>สร้างเมื่อ: {formatDate(order.createdAt, true)}</div>
          <div>หมดเวลาชำระ: {formatDate(order.expiresAt, true)}</div>
          {order.paidAt && <div>ชำระเมื่อ: {formatDate(order.paidAt, true)}</div>}
          <div className="pt-2">
            {items.map((i) => (
              <div key={i.id} className="flex justify-between"><span>{i.productName} × {i.qty}</span><span>{formatBaht(i.qty * i.unitPrice)}</span></div>
            ))}
            <div className="mt-1 flex justify-between border-t pt-1 font-bold"><span>รวม</span><span>{formatBaht(order.total)}</span></div>
          </div>
          <a href={`/order/${order.token}`} target="_blank" rel="noreferrer" className="inline-block pt-2 text-brand-700 underline">เปิดหน้าออเดอร์ของลูกค้า ↗</a>
        </section>

        {canAct && (
          <section className="card space-y-3 p-4">
            <h2 className="font-semibold">ดำเนินการ</h2>
            <p className="text-sm text-slate-500">ตรวจสลิปด้านล่างแล้วกดยืนยัน ระบบจะส่งรหัสให้ลูกค้าทันที</p>
            <Form method="post" className="flex gap-2">
              <button name="intent" value="approve" className="btn-primary flex-1" disabled={busy}
                onClick={(e) => { if (!confirm("ยืนยันว่าได้รับเงินแล้ว?")) e.preventDefault(); }}>
                ยืนยันรับเงิน
              </button>
              <button name="intent" value="cancel" className="btn-outline flex-1 text-rose-600" disabled={busy}
                onClick={(e) => { if (!confirm("ยกเลิกออเดอร์นี้?")) e.preventDefault(); }}>
                ยกเลิก
              </button>
            </Form>
          </section>
        )}

        {delivery.length > 0 && (
          <section className="card p-4 text-sm">
            <h2 className="mb-2 font-semibold">สินค้าที่ส่งมอบ</h2>
            {delivery.map((d) => <div key={d.id}>#{d.id} {d.productName} — {d.email ?? "-"}</div>)}
          </section>
        )}
      </div>

      <section className="card p-4">
        <h2 className="mb-3 font-semibold">สลิปที่ลูกค้าส่ง ({payments.length})</h2>
        {!payments.length && <p className="text-sm text-slate-500">ยังไม่มีสลิป</p>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {payments.map((p) => (
            <div key={p.id} className="rounded-xl border border-slate-200 p-3 text-sm">
              {p.slipKey && (
                <a href={`/admin/slip/${p.slipKey}`} target="_blank" rel="noreferrer">
                  <img src={`/admin/slip/${p.slipKey}`} alt="สลิป" className="mb-2 max-h-80 w-full rounded-lg object-contain bg-slate-50" />
                </a>
              )}
              <div className={`font-semibold ${p.result === "passed" ? "text-emerald-700" : p.result === "failed" ? "text-rose-700" : "text-amber-700"}`}>
                {p.result === "passed" ? "ผ่าน" : p.result === "failed" ? "ไม่ผ่าน" : "ตรวจอัตโนมัติไม่ได้"}
              </div>
              {p.reason && <div className="text-slate-600">{p.reason}</div>}
              {p.amount != null && <div>ยอดในสลิป: {formatBaht(p.amount)}</div>}
              {p.transRef && <div className="break-all text-xs text-slate-500">Ref: {p.transRef}</div>}
              <div className="text-xs text-slate-400">{formatDate(p.createdAt, true)}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
