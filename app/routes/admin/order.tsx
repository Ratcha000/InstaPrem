import { Form, Link, data, useNavigation } from "react-router";
import type { Route } from "./+types/order";
import { and, count, desc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { can } from "~/lib/permissions";
import { formatBaht } from "~/lib/money";
import { cancelOrder, expireOrders, getDelivery, markPaid } from "~/lib/orders.server";
import { Alert, StatusBadge, TicketStatusBadge, formatDate } from "~/components/ui";
import type { TicketStatus } from "~/lib/tickets";

async function load(id: number) {
  const db = getDb();
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
  if (!order) throw data("ไม่พบออเดอร์", { status: 404 });
  // เลยเวลาชำระแล้วแต่ cron ยังไม่ทำงาน → ปิดเป็น "หมดเวลา" + คืนสต็อกที่จองไว้ทันที
  if (order.status === "pending" && order.expiresAt < Date.now()) {
    await expireOrders();
    order.status = "expired";
  }
  const [items, payments, [held]] = await Promise.all([
    db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id)),
    db.select().from(schema.payments).where(eq(schema.payments.orderId, id)).orderBy(desc(schema.payments.id)),
    db
      .select({ n: count() })
      .from(schema.stockItems)
      .where(and(eq(schema.stockItems.orderId, id), eq(schema.stockItems.status, "reserved"))),
  ]);
  return { order, items, payments, reserved: held?.n ?? 0 };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "orders:view");
  const { order, items, payments, reserved } = await load(Number(params.id));
  const delivery = order.status === "paid" ? await getDelivery(order.id) : [];
  // เรื่องแจ้งปัญหาของแต่ละชิ้น (ล่าสุด) — แสดงเฉพาะคนที่มีสิทธิ์ดูเรื่องแจ้งปัญหา
  const tickets = new Map<number, { id: number; code: string; status: TicketStatus }>();
  if (delivery.length && can(admin, "tickets:view")) {
    const rows = await getDb()
      .select({ id: schema.tickets.id, code: schema.tickets.code, status: schema.tickets.status, stockItemId: schema.tickets.stockItemId })
      .from(schema.tickets)
      .where(eq(schema.tickets.orderId, order.id))
      .orderBy(schema.tickets.id);
    for (const t of rows) if (t.stockItemId) tickets.set(t.stockItemId, t);
  }
  return {
    canEdit: can(admin, "orders:edit"),
    order,
    items,
    reserved,
    payments: payments.map(({ raw, ...p }) => p),
    delivery: delivery.map((d) => ({
      id: d.id,
      productName: d.productName,
      categoryName: d.categoryName,
      email: d.credential.email,
      ticket: tickets.get(d.id) ?? null,
    })),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "orders:edit");
  const { order } = await load(Number(params.id));
  const intent = (await request.formData()).get("intent");
  if (intent === "approve" && order.status !== "paid") {
    const ok = await markPaid(order.id);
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
  const { order, items, payments, delivery, canEdit, reserved } = loaderData;
  const busy = useNavigation().state === "submitting";
  const canAct = canEdit && order.status !== "paid" && order.status !== "cancelled";

  return (
    <div className="space-y-4">
      <Link to="/admin/orders" className="text-sm text-slate-500">← ออเดอร์ทั้งหมด</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">{order.code}</h1>
        <StatusBadge status={order.status} />
      </div>
      {order.reviewNote && order.status === "reviewing" && <Alert kind="warn">เหตุผลที่ต้องตรวจเอง: {order.reviewNote}</Alert>}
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
          <ActionBox order={order} lastPayment={payments[0] ?? null} reserved={reserved} qty={items.reduce((n, i) => n + i.qty, 0)} busy={busy} />
        )}

        {delivery.length > 0 && (
          <section className="card p-4 text-sm">
            <h2 className="mb-2 font-semibold">สินค้าที่ส่งมอบ</h2>
            <ul className="divide-y divide-slate-100">
              {delivery.map((d, i) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span>
                    {i + 1}. <span className="text-slate-500">[{d.categoryName}]</span> {d.productName} — {d.email ?? "-"}
                    <span className="ml-1 text-xs text-slate-400">(stock #{d.id})</span>
                  </span>
                  {d.ticket && (
                    <Link to={`/admin/tickets/${d.ticket.id}`} className="flex items-center gap-1 text-xs">
                      {d.ticket.code} <TicketStatusBadge status={d.ticket.status} />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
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

type Payment = Route.ComponentProps["loaderData"]["payments"][number];
type Order = Route.ComponentProps["loaderData"]["order"];

/** กล่อง "ดำเนินการ" — ข้อความ/ปุ่มเปลี่ยนตามสถานะ เพื่อไม่ให้ยืนยันรับเงินผิดออเดอร์ */
function ActionBox({ order, lastPayment, reserved, qty, busy }: { order: Order; lastPayment: Payment | null; reserved: number; qty: number; busy: boolean }) {
  const buttons = (approveLabel: string) => (
    <Form method="post" className="flex gap-2">
      <button
        name="intent"
        value="approve"
        className="btn-primary flex-1"
        disabled={busy}
        onClick={(e) => {
          if (!confirm(`ยืนยันว่าได้รับเงิน ${formatBaht(order.total)} ครบแล้ว? ระบบจะส่งรหัสให้ลูกค้าทันที`)) e.preventDefault();
        }}
      >
        {approveLabel}
      </button>
      <button
        name="intent"
        value="cancel"
        className="btn-outline flex-1 text-rose-600"
        disabled={busy}
        onClick={(e) => {
          if (!confirm("ยกเลิกออเดอร์นี้?")) e.preventDefault();
        }}
      >
        ยกเลิก
      </button>
    </Form>
  );

  if (order.status === "reviewing") {
    return (
      <section className="card space-y-3 border-sky-200 p-4 ring-1 ring-sky-100">
        <h2 className="font-semibold">ดำเนินการ — รอแอดมินตรวจ</h2>
        <p className="text-sm text-slate-600">ตรวจสลิปด้านล่าง (และยอดเข้าในบัญชีธนาคาร) แล้วกดยืนยัน ระบบจะส่งรหัสให้ลูกค้าทันที</p>
        {buttons("ยืนยันรับเงิน")}
      </section>
    );
  }

  // pending / expired: ลูกค้ายังจ่ายไม่สำเร็จ — ไม่ใช่งานของแอดมิน
  const expired = order.status === "expired";
  const minutesLeft = Math.max(0, Math.ceil((order.expiresAt - Date.now()) / 60_000));
  return (
    <section className="card space-y-3 p-4">
      <h2 className="font-semibold">ดำเนินการ</h2>
      <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        <div className="font-semibold">{expired ? "ลูกค้าชำระไม่สำเร็จภายในเวลา" : "ลูกค้ายังชำระไม่สำเร็จ"}</div>
        {lastPayment ? (
          <div className="mt-1">
            สลิปล่าสุด{lastPayment.result === "failed" ? "ไม่ผ่าน" : ""}: {lastPayment.reason ?? "-"}
            {lastPayment.amount != null && lastPayment.amount !== order.total && (
              <> ({formatBaht(lastPayment.amount)} / ต้องจ่าย {formatBaht(order.total)})</>
            )}
          </div>
        ) : (
          <div className="mt-1">ยังไม่ได้ส่งสลิป</div>
        )}
        <div className="mt-1 text-amber-800">
          {expired
            ? "ระบบคืนสต็อกที่จองไว้แล้ว · ไม่ต้องทำอะไร"
            : `ไม่ต้องทำอะไร ${lastPayment ? "รอลูกค้าส่งสลิปใหม่" : "รอลูกค้าชำระเงิน"} · จองสต็อกไว้ ${reserved}/${qty} ชิ้น เหลือเวลาอีก ~${minutesLeft} นาที`}
        </div>
      </div>
      <details className="group rounded-xl border border-slate-200">
        <summary className="cursor-pointer list-none px-3 py-2.5 text-sm text-slate-600 marker:hidden">
          <span className="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
          ยืนยันเอง (เฉพาะเมื่อเช็คในบัญชีธนาคารแล้วว่าได้รับเงินครบ)
        </summary>
        <div className="space-y-2 border-t border-slate-100 p-3">
          <p className="text-xs text-slate-500">
            ใช้เมื่อลูกค้าโอนจริงแต่สลิปตรวจไม่ผ่าน เช่น รูปไม่ชัด หรือโอนแยกหลายครั้ง
            {expired && " · ออเดอร์หมดเวลาแล้ว ระบบจะจองสต็อกใหม่ ถ้าสต็อกไม่พอจะเปลี่ยนเป็น “รอตรวจสอบ” ให้เติมก่อน"}
          </p>
          {buttons("ยืนยันรับเงิน (ตรวจเองแล้ว)")}
        </div>
      </details>
    </section>
  );
}
