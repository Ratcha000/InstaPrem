import { env, waitUntil } from "cloudflare:workers";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { decryptJson, randomCode } from "./crypto.server";
import { formatBaht } from "./money";
import { notifyAdmin } from "./notify.server";
import type { Credential } from "./orders.server";
import { putImage } from "./storage.server";
import {
  MAX_BULK_ITEMS,
  MAX_TICKET_BODY,
  MAX_TICKET_IMAGES,
  TICKET_RESOLUTION,
  TICKET_TOPICS,
  closeStatusFor,
  isClosed,
  parseImages,
  type TicketResolution,
  type TicketStatus,
  type TicketTopic,
} from "./tickets";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const IMAGE_MAX = 4 * 1024 * 1024;

export type Ticket = typeof schema.tickets.$inferSelect;

/* ------------------------- ประวัติการซื้อ ------------------------- */

export const ORDERS_PER_PAGE = 40;

/**
 * สินค้า (บัญชี) ที่ลูกค้าได้รับ แบ่งหน้าตาม "ออเดอร์" (ไม่ตัดกลางออเดอร์) + กรองตามหมวดได้
 * categoryId: undefined = ทุกหมวด, 0 = ไม่มีหมวด
 * ไม่รวมรหัส — ดึงทีละชิ้นด้วย itemDetail
 */
export async function purchasesByCustomer(customerId: number, opts: { page?: number; categoryId?: number } = {}) {
  const cat = opts.categoryId;
  const catSql = cat === undefined ? "" : cat === 0 ? "AND p.category_id IS NULL" : "AND p.category_id = ?";
  const catArgs = cat === undefined || cat === 0 ? [] : [cat];
  // ออเดอร์ที่มีสินค้าตรงเงื่อนไขอย่างน้อย 1 ชิ้น
  const orderWhere = `o.customer_id = ? AND o.status = 'paid' AND EXISTS (
      SELECT 1 FROM stock_items s JOIN products p ON p.id = s.product_id
      WHERE s.order_id = o.id AND s.status = 'sold' ${catSql})`;

  const [totals, categories] = await Promise.all([
    env.DB.prepare(
      `SELECT COUNT(*) AS orders,
              (SELECT COUNT(*) FROM stock_items s JOIN orders o ON o.id = s.order_id JOIN products p ON p.id = s.product_id
               WHERE o.customer_id = ? AND o.status = 'paid' AND s.status = 'sold' ${catSql}) AS items
       FROM orders o WHERE ${orderWhere}`,
    )
      .bind(customerId, ...catArgs, customerId, ...catArgs)
      .first<{ orders: number; items: number }>(),
    env.DB.prepare(
      `SELECT COALESCE(p.category_id, 0) AS id, COALESCE(MAX(c.name), 'อื่น ๆ') AS name, COUNT(*) AS n
       FROM stock_items s
       JOIN orders o ON o.id = s.order_id
       JOIN products p ON p.id = s.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE o.customer_id = ? AND o.status = 'paid' AND s.status = 'sold'
       GROUP BY COALESCE(p.category_id, 0)
       ORDER BY (p.category_id IS NULL), MIN(c.sort_order), name`,
    )
      .bind(customerId)
      .all<{ id: number; name: string; n: number }>()
      .then((r) => r.results),
  ]);

  const totalOrders = totals?.orders ?? 0;
  const pages = Math.max(1, Math.ceil(totalOrders / ORDERS_PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(opts.page ?? 1)));

  const { results: orderRows } = await env.DB.prepare(
    `SELECT o.id FROM orders o WHERE ${orderWhere} ORDER BY o.paid_at DESC, o.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(customerId, ...catArgs, ORDERS_PER_PAGE, (page - 1) * ORDERS_PER_PAGE)
    .all<{ id: number }>();
  const orderIds = orderRows.map((r) => r.id);

  let items: {
    id: number;
    expiresAt: number | null;
    orderCode: string;
    orderToken: string;
    paidAt: number | null;
    productName: string;
    image: string | null;
    categoryName: string | null;
    ticketCode: string | null;
    ticketStatus: TicketStatus | null;
    ticketResolution: TicketResolution | null;
    ticketUnread: number | null;
    ticketCount: number;
  }[] = [];
  if (orderIds.length) {
    const r = await env.DB.prepare(
      `SELECT s.id, s.expires_at AS expiresAt, o.code AS orderCode, o.token AS orderToken, o.paid_at AS paidAt,
              p.name AS productName, p.image, c.name AS categoryName,
              t.code AS ticketCode, t.status AS ticketStatus, t.resolution AS ticketResolution, t.customer_unread AS ticketUnread,
              (SELECT COUNT(*) FROM tickets t3 WHERE t3.stock_item_id = s.id AND t3.customer_id = ?) AS ticketCount
       FROM stock_items s
       JOIN orders o ON o.id = s.order_id
       JOIN products p ON p.id = s.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN tickets t ON t.id = (SELECT MAX(t2.id) FROM tickets t2 WHERE t2.stock_item_id = s.id AND t2.customer_id = ?)
       WHERE o.id IN (${orderIds.map(() => "?").join(",")}) AND s.status = 'sold' ${catSql}
       ORDER BY o.paid_at DESC, o.id DESC, s.id`,
    )
      .bind(customerId, customerId, ...orderIds, ...catArgs)
      .all<(typeof items)[number]>();
    items = r.results;
  }

  return {
    items: items.map(({ ticketCode, ticketStatus, ticketResolution, ticketUnread, ticketCount, ...r }) => ({
      ...r,
      ticket:
        ticketCode && ticketStatus
          ? { code: ticketCode, status: ticketStatus, resolution: ticketResolution, unread: !!ticketUnread, count: ticketCount }
          : null,
    })),
    page,
    pages,
    totalOrders,
    totalItems: totals?.items ?? 0,
    categories,
  };
}

/** รายละเอียดของชิ้นเดียว (รหัสบัญชี + ประวัติแจ้งปัญหาของชิ้นนี้เท่านั้น) — null ถ้าไม่ใช่ของลูกค้าคนนี้ */
export async function itemDetail(customerId: number, stockItemId: number) {
  if (!Number.isInteger(stockItemId) || stockItemId <= 0) return null;
  const row = await env.DB.prepare(
    `SELECT s.id, s.payload, s.expires_at AS expiresAt, p.screen_info AS screenInfo
     FROM stock_items s
     JOIN orders o ON o.id = s.order_id
     JOIN products p ON p.id = s.product_id
     WHERE s.id = ?1 AND o.customer_id = ?2 AND o.status = 'paid' AND s.status = 'sold'`,
  )
    .bind(stockItemId, customerId)
    .first<{ id: number; payload: string; expiresAt: number | null; screenInfo: string | null }>();
  if (!row) return null;
  const tickets = await getDb()
    .select({
      code: schema.tickets.code,
      topic: schema.tickets.topic,
      status: schema.tickets.status,
      resolution: schema.tickets.resolution,
      customerUnread: schema.tickets.customerUnread,
      createdAt: schema.tickets.createdAt,
    })
    .from(schema.tickets)
    .where(and(eq(schema.tickets.customerId, customerId), eq(schema.tickets.stockItemId, row.id)))
    .orderBy(desc(schema.tickets.id));
  return {
    id: row.id,
    expiresAt: row.expiresAt,
    screenInfo: row.screenInfo,
    credential: await decryptJson<Credential>(row.payload),
    tickets,
  };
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

/** หลายชิ้นพร้อมกัน — คืนเฉพาะชิ้นที่เป็นของลูกค้าคนนี้จริง (เรียงตาม id ที่ส่งมา) */
export async function ownedStockItems(customerId: number, ids: number[]) {
  const valid = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_BULK_ITEMS);
  if (!valid.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.order_id AS orderId, s.expires_at AS expiresAt, p.name AS productName, o.code AS orderCode,
            (SELECT t.code FROM tickets t WHERE t.stock_item_id = s.id AND t.status IN ('open','in_progress')
             ORDER BY t.id DESC LIMIT 1) AS openTicket,
            (SELECT COUNT(*) FROM tickets t WHERE t.stock_item_id = s.id) AS prevCount,
            (SELECT t.resolution FROM tickets t WHERE t.stock_item_id = s.id ORDER BY t.id DESC LIMIT 1) AS lastResolution
     FROM stock_items s
     JOIN orders o ON o.id = s.order_id
     JOIN products p ON p.id = s.product_id
     WHERE s.id IN (${valid.map(() => "?").join(",")}) AND o.customer_id = ? AND o.status = 'paid' AND s.status = 'sold'`,
  )
    .bind(...valid, customerId)
    .all<{
      id: number;
      orderId: number;
      expiresAt: number | null;
      productName: string;
      orderCode: string;
      openTicket: string | null;
      prevCount: number;
      lastResolution: TicketResolution | null;
    }>();
  const byId = new Map(results.map((r) => [r.id, r]));
  return valid.flatMap((id) => byId.get(id) ?? []);
}

/** รหัสบัญชีหลายชิ้น (เฉพาะของลูกค้าคนนี้) สำหรับปุ่ม "คัดลอก" — เรียงตาม id ที่ส่งมา */
export async function ownedCredentials(customerId: number, ids: number[]) {
  const valid = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_BULK_ITEMS);
  if (!valid.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.payload, s.expires_at AS expiresAt, p.name AS productName, p.screen_info AS screenInfo,
            c.name AS categoryName, o.code AS orderCode
     FROM stock_items s
     JOIN orders o ON o.id = s.order_id
     JOIN products p ON p.id = s.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE s.id IN (${valid.map(() => "?").join(",")}) AND o.customer_id = ? AND o.status = 'paid' AND s.status = 'sold'`,
  )
    .bind(...valid, customerId)
    .all<{ id: number; payload: string; expiresAt: number | null; productName: string; screenInfo: string | null; categoryName: string | null; orderCode: string }>();
  const byId = new Map(results.map((r) => [r.id, r]));
  return Promise.all(
    valid.flatMap((id) => byId.get(id) ?? []).map(async ({ payload, ...r }) => {
      const credential = await decryptJson<Credential>(payload);
      return { ...r, credential: { ...credential, profile: credential.profile ?? r.screenInfo ?? undefined } };
    }),
  );
}

/** เรื่องแจ้งปัญหาล่าสุดของแต่ละชิ้นในออเดอร์ (ของลูกค้าคนนี้) → Map<stockItemId, ticket> */
export async function latestTicketsForOrder(customerId: number, orderId: number) {
  const rows = await getDb()
    .select({
      stockItemId: schema.tickets.stockItemId,
      code: schema.tickets.code,
      status: schema.tickets.status,
      resolution: schema.tickets.resolution,
      customerUnread: schema.tickets.customerUnread,
    })
    .from(schema.tickets)
    .where(and(eq(schema.tickets.customerId, customerId), eq(schema.tickets.orderId, orderId)))
    .orderBy(asc(schema.tickets.id));
  const map = new Map<number, (typeof rows)[number]>();
  for (const r of rows) if (r.stockItemId) map.set(r.stockItemId, r); // ตัวหลังทับตัวก่อน = ล่าสุด
  return map;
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
  item: { id: number; orderId: number; productName: string; orderCode: string; prevCount?: number };
  customerEmail: string;
  topic: TicketTopic;
  body: string;
  files: File[];
  notify?: boolean;
}) {
  const db = getDb();
  // สร้างเฉพาะเมื่อสินค้าชิ้นนี้ยังไม่มีเรื่องที่เปิดอยู่ — เช็คและ insert ในคำสั่งเดียว (atomic)
  // กันกดส่งรัว ๆ / ส่งพร้อมกันหลายแท็บ แล้วได้หลายเรื่องของชิ้นเดียวกัน
  const code = `TK${randomCode(8)}`;
  const created = await env.DB.prepare(
    `INSERT INTO tickets (code, customer_id, order_id, stock_item_id, product_name, topic)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE NOT EXISTS (SELECT 1 FROM tickets WHERE stock_item_id = ?4 AND status IN ('open', 'in_progress'))
     RETURNING id`,
  )
    .bind(code, input.customerId, input.item.orderId, input.item.id, input.item.productName, input.topic)
    .first<{ id: number }>();
  if (!created) return null;
  const ticket = { id: created.id, code };
  const images = await uploadImages(ticket.id, input.files);
  await db.insert(schema.ticketMessages).values({
    ticketId: ticket.id,
    sender: "customer",
    body: input.body,
    images: JSON.stringify(images),
  });
  if (input.notify !== false) waitUntil(notifyAdmin(newTicketMessage(ticket, input.item, input.topic, input.customerEmail)));
  return ticket;
}

function newTicketMessage(
  ticket: { code: string },
  item: { productName: string; orderCode: string; prevCount?: number },
  topic: TicketTopic,
  customerEmail: string,
) {
  return `[แจ้งปัญหา${item.prevCount ? ` ซ้ำครั้งที่ ${item.prevCount + 1}` : ""}] ${ticket.code} · ${item.productName} (ออเดอร์ ${item.orderCode})\n${TICKET_TOPICS[topic]} — ${customerEmail}`;
}

/** แจ้งปัญหาหลายชิ้นพร้อมกัน → แยกเป็นเรื่องละชิ้น (ติดตาม/ปิดเรื่องได้ทีละชิ้น) แต่แจ้งแอดมินครั้งเดียว */
export async function createTickets(input: {
  customerId: number;
  customerEmail: string;
  items: { id: number; orderId: number; productName: string; orderCode: string; prevCount?: number }[];
  topic: TicketTopic;
  body: string;
  files: File[];
}) {
  const made: { ticket: { id: number; code: string }; item: (typeof input.items)[number] }[] = [];
  for (const item of input.items) {
    // null = มีเรื่องเปิดอยู่แล้ว (เช่น เพิ่งส่งจากอีกแท็บ) → ข้าม
    const ticket = await createTicket({ ...input, item, notify: false });
    if (ticket) made.push({ ticket, item });
  }
  const tickets = made.map((m) => m.ticket);
  if (made.length === 1) {
    waitUntil(notifyAdmin(newTicketMessage(made[0].ticket, made[0].item, input.topic, input.customerEmail)));
  } else if (made.length > 1) {
    const lines = made.map(({ ticket: t, item }) => `• ${t.code} · ${item.productName} (${item.orderCode})${item.prevCount ? ` — แจ้งซ้ำครั้งที่ ${item.prevCount + 1}` : ""}`).join("\n");
    waitUntil(notifyAdmin(`[แจ้งปัญหา ${tickets.length} ชิ้น] ${TICKET_TOPICS[input.topic]} — ${input.customerEmail}\n${lines}`));
  }
  return tickets;
}

/** เรื่องอื่นของสินค้าชิ้นเดียวกัน (ไว้ดูว่าเคยแจ้งปัญหามาก่อนไหม) */
export async function otherTicketsForItem(ticket: Ticket) {
  if (!ticket.stockItemId) return [];
  return getDb()
    .select({
      id: schema.tickets.id,
      code: schema.tickets.code,
      topic: schema.tickets.topic,
      status: schema.tickets.status,
      resolution: schema.tickets.resolution,
      createdAt: schema.tickets.createdAt,
    })
    .from(schema.tickets)
    .where(and(eq(schema.tickets.stockItemId, ticket.stockItemId), ne(schema.tickets.id, ticket.id)))
    .orderBy(desc(schema.tickets.id));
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

export async function adminReply(
  ticket: Ticket,
  admin: { id: number },
  body: string,
  files: File[],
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
  return { ok: "ส่งข้อความแล้ว" } as const;
}

export async function closeTicket(
  ticket: Ticket,
  admin: { id: number },
  resolution: Exclude<TicketResolution, "replaced">,
  note: string,
  refundAmount: number | null,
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
  return { ok: `ปิดเรื่องแล้ว (${label})` } as const;
}
