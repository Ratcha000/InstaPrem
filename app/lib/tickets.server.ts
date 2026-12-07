import { env, waitUntil } from "cloudflare:workers";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { decryptJson, randomCode } from "./crypto.server";
import { sendEmail, ticketUpdateEmail } from "./email.server";
import { formatBaht } from "./money";
import { notifyAdmin } from "./notify.server";
import type { Credential } from "./orders.server";
import { getSettings } from "./settings.server";
import { putImage } from "./storage.server";
import {
  MAX_TICKET_BODY,
  MAX_TICKET_IMAGES,
  TICKET_RESOLUTION,
  TICKET_TOPICS,
  closeStatusFor,
  isClosed,
  parseImages,
  type TicketResolution,
  type TicketTopic,
} from "./tickets";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const IMAGE_MAX = 4 * 1024 * 1024;

export type Ticket = typeof schema.tickets.$inferSelect;

/* ------------------------- ประวัติการซื้อ ------------------------- */

/** สินค้า (บัญชี) ทุกชิ้นที่ลูกค้าได้รับ พร้อมเรื่องแจ้งปัญหาที่ยังเปิดอยู่ */
export async function purchasesByCustomer(customerId: number) {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.expires_at AS expiresAt, o.code AS orderCode, o.token AS orderToken, o.paid_at AS paidAt,
            p.name AS productName, p.image, p.duration_days AS durationDays, p.screen_info AS screenInfo,
            (SELECT t.code FROM tickets t WHERE t.stock_item_id = s.id AND t.status IN ('open','in_progress')
             ORDER BY t.id DESC LIMIT 1) AS openTicket
     FROM stock_items s
     JOIN orders o ON o.id = s.order_id
     JOIN products p ON p.id = s.product_id
     WHERE o.customer_id = ? AND o.status = 'paid' AND s.status = 'sold'
     ORDER BY o.id DESC, s.id
     LIMIT 300`,
  )
    .bind(customerId)
    .all<{
      id: number;
      expiresAt: number | null;
      orderCode: string;
      orderToken: string;
      paidAt: number | null;
      productName: string;
      image: string | null;
      durationDays: number | null;
      screenInfo: string | null;
      openTicket: string | null;
    }>();
  return results;
}

export async function ordersByCustomer(customerId: number) {
  return getDb()
    .select({
      code: schema.orders.code,
      token: schema.orders.token,
      status: schema.orders.status,
      total: schema.orders.total,
      createdAt: schema.orders.createdAt,
    })
    .from(schema.orders)
    .where(eq(schema.orders.customerId, customerId))
    .orderBy(desc(schema.orders.id))
    .limit(100);
}

/** บัญชีที่ลูกค้าคนนี้ซื้อไปจริงและชำระเงินแล้ว (null = ไม่ใช่ของเขา) */
export async function ownedStockItem(customerId: number, stockItemId: number) {
  if (!Number.isInteger(stockItemId) || stockItemId <= 0) return null;
  const row = await env.DB.prepare(
    `SELECT s.id, s.order_id AS orderId, s.expires_at AS expiresAt, p.name AS productName, o.code AS orderCode
     FROM stock_items s
     JOIN orders o ON o.id = s.order_id
     JOIN products p ON p.id = s.product_id
     WHERE s.id = ?1 AND o.customer_id = ?2 AND o.status = 'paid' AND s.status = 'sold'`,
  )
    .bind(stockItemId, customerId)
    .first<{ id: number; orderId: number; expiresAt: number | null; productName: string; orderCode: string }>();
  return row ?? null;
}

export async function openTicketForItem(stockItemId: number) {
  const [t] = await getDb()
    .select({ code: schema.tickets.code })
    .from(schema.tickets)
    .where(and(eq(schema.tickets.stockItemId, stockItemId), inArray(schema.tickets.status, ["open", "in_progress"])))
    .limit(1);
  return t?.code ?? null;
}

/* ----------------------------- ข้อความ ----------------------------- */

export function cleanBody(input: unknown): string {
  return String(input ?? "").replace(/\r\n/g, "\n").trim().slice(0, MAX_TICKET_BODY);
}

/** ดึงไฟล์รูปจากฟอร์ม + ตรวจชนิด/ขนาดก่อนอัปโหลด */
export function imagesFromForm(form: FormData, field = "images"): { files: File[] } | { error: string } {
  const files = form.getAll(field).filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_TICKET_IMAGES) return { error: `แนบรูปได้ไม่เกิน ${MAX_TICKET_IMAGES} รูป` };
  for (const f of files) {
    if (!IMAGE_TYPES.has(f.type)) return { error: "รองรับเฉพาะรูป JPG, PNG, WebP" };
    if (f.size > IMAGE_MAX) return { error: "รูปใหญ่เกิน 4 MB" };
  }
  return { files };
}

async function uploadImages(ticketId: number, files: File[]): Promise<string[]> {
  return Promise.all(files.map((f) => putImage(`tickets/${ticketId}`, f, IMAGE_MAX)));
}

export async function ticketMessages(ticketId: number) {
  const rows = await getDb()
    .select()
    .from(schema.ticketMessages)
    .where(eq(schema.ticketMessages.ticketId, ticketId))
    .orderBy(asc(schema.ticketMessages.id));
  return rows.map((m) => ({ id: m.id, sender: m.sender, body: m.body, images: parseImages(m.images), createdAt: m.createdAt }));
}

/* --------------------------- ฝั่งลูกค้า --------------------------- */

export async function createTicket(input: {
  customerId: number;
  item: { id: number; orderId: number; productName: string; orderCode: string };
  customerEmail: string;
  topic: TicketTopic;
  body: string;
  files: File[];
}) {
  const db = getDb();
  const [ticket] = await db
    .insert(schema.tickets)
    .values({
      code: `TK${randomCode(8)}`,
      customerId: input.customerId,
      orderId: input.item.orderId,
      stockItemId: input.item.id,
      productName: input.item.productName,
      topic: input.topic,
    })
    .returning();
  const images = await uploadImages(ticket.id, input.files);
  await db.insert(schema.ticketMessages).values({
    ticketId: ticket.id,
    sender: "customer",
    body: input.body,
    images: JSON.stringify(images),
  });
  waitUntil(
    notifyAdmin(
      `[แจ้งปัญหา] ${ticket.code} · ${input.item.productName} (ออเดอร์ ${input.item.orderCode})\n${TICKET_TOPICS[input.topic]} — ${input.customerEmail}`,
    ),
  );
  return ticket;
}

export async function getCustomerTicket(customerId: number, code: string) {
  const [t] = await getDb()
    .select()
    .from(schema.tickets)
    .where(and(eq(schema.tickets.code, code), eq(schema.tickets.customerId, customerId)))
    .limit(1);
  return t ?? null;
}

export async function customerReply(ticket: Ticket, customerEmail: string, body: string, files: File[]) {
  if (isClosed(ticket.status)) return { error: "เรื่องนี้ปิดแล้ว หากยังพบปัญหา กรุณาแจ้งเรื่องใหม่" } as const;
  const images = await uploadImages(ticket.id, files);
  const db = getDb();
  await db.batch([
    db.insert(schema.ticketMessages).values({ ticketId: ticket.id, sender: "customer", body, images: JSON.stringify(images) }),
    db
      .update(schema.tickets)
      .set({ adminUnread: true, customerUnread: false, updatedAt: Date.now() })
      .where(eq(schema.tickets.id, ticket.id)),
  ]);
  waitUntil(notifyAdmin(`[ลูกค้าตอบกลับ] ${ticket.code} · ${ticket.productName} — ${customerEmail}`));
  return { ok: true } as const;
}

export async function markCustomerRead(ticketId: number) {
  await getDb().update(schema.tickets).set({ customerUnread: false }).where(eq(schema.tickets.id, ticketId));
}

export async function customerUnreadCount(customerId: number) {
  return getDb().$count(schema.tickets, and(eq(schema.tickets.customerId, customerId), eq(schema.tickets.customerUnread, true)));
}

/** รหัสบัญชีใหม่ที่ได้จากการเปลี่ยน (แสดงในหน้าเรื่องของลูกค้า) */
export async function replacementCredential(ticket: Ticket) {
  if (!ticket.replacementStockItemId) return null;
  const [row] = await getDb()
    .select({ payload: schema.stockItems.payload, expiresAt: schema.stockItems.expiresAt, status: schema.stockItems.status })
    .from(schema.stockItems)
    .where(and(eq(schema.stockItems.id, ticket.replacementStockItemId), eq(schema.stockItems.orderId, ticket.orderId)));
  if (!row || row.status !== "sold") return null;
  return { expiresAt: row.expiresAt, credential: await decryptJson<Credential>(row.payload) };
}

/* ---------------------------- ฝั่งแอดมิน ---------------------------- */

/** เรื่องที่ยังไม่ปิดและลูกค้าส่งข้อความใหม่มา (แสดงเป็นตัวเลขที่เมนู) */
export async function adminPendingCount() {
  return getDb().$count(
    schema.tickets,
    and(inArray(schema.tickets.status, ["open", "in_progress"]), eq(schema.tickets.adminUnread, true)),
  );
}

/** แจ้งลูกค้า: ขึ้นจุดแดงที่กระดิ่ง + ส่งอีเมล */
async function notifyCustomer(ticket: Ticket, summary: string, origin: string) {
  const [c] = await getDb()
    .select({ email: schema.customers.email })
    .from(schema.customers)
    .where(eq(schema.customers.id, ticket.customerId));
  if (!c) return;
  const settings = await getSettings();
  waitUntil(sendEmail(ticketUpdateEmail(settings.shopName, c.email, ticket.code, `${origin}/account/tickets/${ticket.code}`, summary)));
}

export async function adminReply(
  ticket: Ticket,
  admin: { id: number },
  body: string,
  files: File[],
  origin: string,
) {
  if (isClosed(ticket.status)) return { error: "เรื่องนี้ปิดแล้ว" } as const;
  const images = await uploadImages(ticket.id, files);
  const db = getDb();
  await db.batch([
    db.insert(schema.ticketMessages).values({ ticketId: ticket.id, sender: "admin", adminId: admin.id, body, images: JSON.stringify(images) }),
    db
      .update(schema.tickets)
      .set({ status: "in_progress", customerUnread: true, adminUnread: false, updatedAt: Date.now() })
      .where(eq(schema.tickets.id, ticket.id)),
  ]);
  await notifyCustomer(ticket, "เจ้าหน้าที่ตอบกลับแล้ว", origin);
  return { ok: "ส่งข้อความแล้ว" } as const;
}

export async function closeTicket(
  ticket: Ticket,
  admin: { id: number },
  resolution: Exclude<TicketResolution, "replaced">,
  note: string,
  refundAmount: number | null,
  origin: string,
) {
  if (isClosed(ticket.status)) return { error: "เรื่องนี้ปิดแล้ว" } as const;
  const now = Date.now();
  const label = TICKET_RESOLUTION[resolution];
  const db = getDb();
  await db.batch([
    db.insert(schema.ticketMessages).values({
      ticketId: ticket.id,
      sender: "system",
      adminId: admin.id,
      body: [`ปิดเรื่อง: ${label}`, refundAmount ? `ยอดคืนเงิน ${formatBaht(refundAmount)}` : null, note || null]
        .filter(Boolean)
        .join("\n"),
    }),
    db
      .update(schema.tickets)
      .set({
        status: closeStatusFor(resolution),
        resolution,
        refundAmount,
        customerUnread: true,
        adminUnread: false,
        updatedAt: now,
        closedAt: now,
      })
      .where(eq(schema.tickets.id, ticket.id)),
  ]);
  await notifyCustomer(ticket, label, origin);
  return { ok: `ปิดเรื่องแล้ว (${label})` } as const;
}
