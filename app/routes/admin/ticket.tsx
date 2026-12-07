import { useState } from "react";
import { Form, Link, data, useNavigation } from "react-router";
import type { Route } from "./+types/ticket";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { decryptJson } from "~/lib/crypto.server";
import { formatBaht, parseBaht } from "~/lib/money";
import type { Credential } from "~/lib/orders.server";
import { can } from "~/lib/permissions";
import { MAX_TICKET_BODY, MAX_TICKET_IMAGES, TICKET_RESOLUTION, TICKET_TOPICS, isClosed, isTicketResolution } from "~/lib/tickets";
import { adminReply, cleanBody, closeTicket, imagesFromForm, otherTicketsForItem, replacementCredential, ticketMessages } from "~/lib/tickets.server";
import { Alert, TicketStatusBadge, formatDate } from "~/components/ui";
import { MultiImageInput } from "~/components/image-input";
import { TicketThread } from "~/components/ticket-thread";

const STOCK_STATUS: Record<string, string> = { sold: "ส่งมอบแล้ว", disabled: "ปิดใช้แล้ว", available: "ว่าง", reserved: "จองอยู่" };

async function loadTicket(id: number) {
  const [ticket] = await getDb().select().from(schema.tickets).where(eq(schema.tickets.id, id));
  if (!ticket) throw data("ไม่พบเรื่องนี้", { status: 404 });
  return ticket;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "tickets:view");
  const ticket = await loadTicket(Number(params.id));
  const db = getDb();
  if (ticket.adminUnread) await db.update(schema.tickets).set({ adminUnread: false }).where(eq(schema.tickets.id, ticket.id));
  const canEdit = can(admin, "tickets:edit");

  const [[customer], [order], messages, [item]] = await Promise.all([
    db.select({ id: schema.customers.id, email: schema.customers.email, name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, ticket.customerId)),
    db.select({ id: schema.orders.id, code: schema.orders.code, paidAt: schema.orders.paidAt, total: schema.orders.total }).from(schema.orders).where(eq(schema.orders.id, ticket.orderId)),
    ticketMessages(ticket.id),
    ticket.stockItemId
      ? db
          .select({ payload: schema.stockItems.payload, status: schema.stockItems.status, expiresAt: schema.stockItems.expiresAt, label: schema.stockItems.label })
          .from(schema.stockItems)
          .where(eq(schema.stockItems.id, ticket.stockItemId))
      : Promise.resolve([]),
  ]);

  // รหัสบัญชีที่มีปัญหา: แสดงเฉพาะคนที่มีสิทธิ์แก้ไขเรื่อง
  const credential = canEdit && item ? await decryptJson<Credential>(item.payload) : null;

  return {
    canEdit,
    ticket: { ...ticket, adminUnread: false },
    customer,
    order,
    messages,
    item: item ? { status: item.status, expiresAt: item.expiresAt, label: item.label, credential } : null,
    replacement: canEdit ? await replacementCredential(ticket) : null,
    history: await otherTicketsForItem(ticket),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "tickets:edit");
  const ticket = await loadTicket(Number(params.id));
  const form = await request.formData();
  const intent = form.get("intent");
  const note = cleanBody(form.get("note"));
  const log = (action: string, summary: string, after?: unknown) =>
    audit(admin, request, { action, entity: "ticket", entityId: ticket.id, summary, before: { status: ticket.status }, after });

  if (intent === "reply") {
    const body = cleanBody(form.get("body"));
    if (!body) return data({ error: "กรุณาพิมพ์ข้อความ" }, { status: 400 });
    const imgs = imagesFromForm(form);
    if ("error" in imgs) return data({ error: imgs.error }, { status: 400 });
    const res = await adminReply(ticket, admin, body, imgs.files);
    if ("ok" in res) await log("reply", `ตอบเรื่อง ${ticket.code}`, { status: "in_progress" });
    return res;
  }

  if (intent === "close") {
    const resolution = form.get("resolution");
    if (!isTicketResolution(resolution) || resolution === "replaced") return data({ error: "กรุณาเลือกผลการดำเนินการ" }, { status: 400 });
    let refund: number | null = null;
    if (resolution === "refunded") {
      refund = parseBaht(form.get("refund") as string | null);
      if (!refund) return data({ error: "กรุณากรอกยอดเงินที่คืน" }, { status: 400 });
    }
    if (resolution === "rejected" && !note) return data({ error: "กรุณาระบุเหตุผลให้ลูกค้าทราบ" }, { status: 400 });
    const res = await closeTicket(ticket, admin, resolution, note, refund);
    if ("ok" in res) await log("close", `ปิดเรื่อง ${ticket.code}: ${TICKET_RESOLUTION[resolution]}`, { resolution, refundAmount: refund });
    return res;
  }

  return data({ error: "ทำรายการไม่ได้" }, { status: 400 });
}

export default function AdminTicket({ loaderData, actionData }: Route.ComponentProps) {
  const { ticket, customer, order, messages, item, replacement, canEdit, history } = loaderData;
  const earlier = history.filter((h) => h.id < ticket.id);
  const busy = useNavigation().state === "submitting";
  const closed = isClosed(ticket.status);
  const [resolution, setResolution] = useState("fixed");

  return (
    <div className="space-y-4">
      <Link to="/admin/tickets" className="text-sm text-slate-500">← แจ้งปัญหาทั้งหมด</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">{ticket.code}</h1>
        <TicketStatusBadge status={ticket.status} />
        {earlier.length > 0 && <span className="badge bg-rose-100 text-rose-700">แจ้งซ้ำครั้งที่ {earlier.length + 1}</span>}
      </div>
      {actionData && "ok" in actionData && <Alert kind="success">{actionData.ok}</Alert>}
      {actionData && "error" in actionData && <Alert kind="error">{actionData.error}</Alert>}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <TicketThread messages={messages} viewer="admin" />
          {canEdit && !closed && (
            <Form key={messages.length} method="post" encType="multipart/form-data" className="card space-y-3 p-4">
              <h2 className="font-semibold">ตอบกลับลูกค้า</h2>
              <textarea name="body" rows={3} required maxLength={MAX_TICKET_BODY} placeholder="พิมพ์ข้อความ…" className="input" />
              <MultiImageInput name="images" max={MAX_TICKET_IMAGES} />
              <button name="intent" value="reply" className="btn-primary w-full" disabled={busy}>ส่งข้อความ (ลูกค้าเห็นแจ้งเตือนที่กระดิ่ง)</button>
            </Form>
          )}
        </div>

        <aside className="space-y-4">
          <section className="card space-y-1 p-4 text-sm">
            <h2 className="mb-2 font-semibold">รายละเอียด</h2>
            <div><span className="text-slate-500">สินค้า:</span> <b>{ticket.productName}</b></div>
            <div><span className="text-slate-500">หัวข้อ:</span> {TICKET_TOPICS[ticket.topic]}</div>
            <div><span className="text-slate-500">แจ้งเมื่อ:</span> {formatDate(ticket.createdAt, true)}</div>
            {customer && (
              <div>
                <span className="text-slate-500">ลูกค้า:</span>{" "}
                <Link to={`/admin/customers/${customer.id}`} className="text-brand-700 underline">{customer.name || customer.email}</Link>
                <div className="truncate text-xs text-slate-500">{customer.email}</div>
              </div>
            )}
            {order && (
              <div>
                <span className="text-slate-500">ออเดอร์:</span>{" "}
                <Link to={`/admin/orders/${order.id}`} className="text-brand-700 underline">{order.code}</Link> ({formatBaht(order.total)})
              </div>
            )}
            {ticket.resolution && (
              <div className="pt-2 font-semibold text-emerald-700">
                ผล: {TICKET_RESOLUTION[ticket.resolution]}
                {ticket.refundAmount ? ` ${formatBaht(ticket.refundAmount)}` : ""}
              </div>
            )}
          </section>

          {history.length > 0 && (
            <section className="card p-4 text-sm">
              <h2 className="mb-2 font-semibold">สินค้าชิ้นนี้เคยแจ้งปัญหา ({history.length} เรื่องอื่น)</h2>
              <ul className="space-y-1.5">
                {history.map((h) => (
                  <li key={h.id}>
                    <Link to={`/admin/tickets/${h.id}`} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 hover:bg-slate-100">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium">{h.code} · {TICKET_TOPICS[h.topic]}</div>
                        <div className="text-xs text-slate-500">
                          {formatDate(h.createdAt)}
                          {h.resolution ? ` · ${TICKET_RESOLUTION[h.resolution]}` : ""}
                        </div>
                      </div>
                      <TicketStatusBadge status={h.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {item && (
            <section className="card space-y-1 p-4 text-sm">
              <h2 className="mb-2 font-semibold">บัญชีที่แจ้งปัญหา</h2>
              <div className="text-xs text-slate-500">
                สถานะในสต็อก: {STOCK_STATUS[item.status] ?? item.status}
                {item.expiresAt ? ` · หมดอายุ ${formatDate(item.expiresAt)}` : ""}
              </div>
              {item.credential ? (
                <div className="space-y-0.5 break-all rounded-lg bg-slate-50 p-2 font-mono text-xs">
                  {item.credential.email && <div>อีเมล: {item.credential.email}</div>}
                  {item.credential.password && <div>รหัส: {item.credential.password}</div>}
                  {item.credential.profile && <div>โปรไฟล์: {item.credential.profile}</div>}
                  {item.credential.pin && <div>PIN: {item.credential.pin}</div>}
                </div>
              ) : (
                <div>{item.label || "-"}</div>
              )}
              {replacement && (
                <div className="mt-2 space-y-0.5 break-all rounded-lg bg-emerald-50 p-2 font-mono text-xs">
                  <div className="font-sans font-semibold text-emerald-800">บัญชีใหม่ที่ส่งให้</div>
                  {replacement.credential.email && <div>อีเมล: {replacement.credential.email}</div>}
                  {replacement.credential.password && <div>รหัส: {replacement.credential.password}</div>}
                </div>
              )}
            </section>
          )}

          {canEdit && !closed && (
            <>
              <Form method="post" className="card space-y-3 p-4">
                <h2 className="font-semibold">ปิดเรื่อง</h2>
                <select name="resolution" value={resolution} onChange={(e) => setResolution(e.target.value)} className="input">
                  <option value="fixed">{TICKET_RESOLUTION.fixed}</option>
                  <option value="refunded">{TICKET_RESOLUTION.refunded}</option>
                  <option value="rejected">{TICKET_RESOLUTION.rejected}</option>
                </select>
                {resolution === "refunded" && (
                  <input name="refund" inputMode="decimal" required placeholder="ยอดที่คืน (บาท)" className="input" />
                )}
                <textarea
                  name="note"
                  rows={2}
                  maxLength={MAX_TICKET_BODY}
                  required={resolution === "rejected"}
                  placeholder={resolution === "rejected" ? "เหตุผล (ลูกค้าจะเห็น)" : "ข้อความถึงลูกค้า (ไม่บังคับ)"}
                  className="input"
                />
                <button
                  name="intent"
                  value="close"
                  className={`btn w-full text-white ${resolution === "rejected" ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-600 hover:bg-emerald-700"}`}
                  disabled={busy}
                  onClick={(e) => { if (!confirm("ปิดเรื่องนี้?")) e.preventDefault(); }}>
                  ปิดเรื่องและแจ้งลูกค้า
                </button>
              </Form>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
