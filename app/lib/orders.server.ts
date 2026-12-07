import { env, waitUntil } from "cloudflare:workers";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { decryptJson, randomCode, randomToken } from "./crypto.server";
import { isUniqueError } from "./db-errors";
import { formatBaht } from "./money";
import { notifyAdmin } from "./notify.server";
import { getSettings } from "./settings.server";
import { verifySlip } from "./slip.server";
import { putImage } from "./storage.server";

export const MAX_QTY_PER_ITEM = 10;
/** ลูกค้า 1 คนมีออเดอร์ที่ยังไม่ชำระ (และยังไม่หมดเวลา) ได้พร้อมกันกี่ออเดอร์ — กันการกักสต็อก */
export const MAX_PENDING_ORDERS = 2;
/** กดสั่งซื้อซ้ำภายในช่วงนี้ (ดับเบิลคลิก / ส่งฟอร์มซ้ำ) → พาไปออเดอร์เดิมแทนการสร้างใหม่ */
const DUPLICATE_WINDOW_MS = 15_000;

export type CartLine = { productId: number; qty: number };
export type Credential = {
  email?: string;
  password?: string;
  profile?: string;
  pin?: string;
  note?: string;
};

export function parseCart(json: unknown): CartLine[] {
  if (typeof json !== "string") return [];
  try {
    const raw = JSON.parse(json);
    if (!Array.isArray(raw)) return [];
    const merged = new Map<number, number>();
    for (const l of raw) {
      const id = Number(l?.productId);
      const qty = Math.floor(Number(l?.qty));
      if (!Number.isInteger(id) || id <= 0 || !(qty > 0)) continue;
      merged.set(id, Math.min((merged.get(id) ?? 0) + qty, MAX_QTY_PER_ITEM));
    }
    return [...merged].map(([productId, qty]) => ({ productId, qty })).slice(0, 20);
  } catch {
    return [];
  }
}

/** จองสต็อกให้ออเดอร์ · คืนชื่อสินค้าที่ของไม่พอ (ถ้ามี) */
const DAY_MS = 86_400_000;

/**
 * เงื่อนไข SQL: สต็อกชิ้นนี้ "ขายได้" หรือไม่ — ใช้ร่วมกันทั้งการแจก, จำนวนคงเหลือหน้าร้าน และแดชบอร์ด
 * ขายได้ = พร้อมขาย และเหลืออายุ ≥ "ระยะเวลาใช้งาน" ของสินค้า (ลูกค้าได้ครบตามวันที่จ่าย)
 * สินค้าที่ไม่ได้ระบุจำนวนวัน → แค่ยังไม่หมดอายุ · ชิ้นที่ไม่มีวันหมดอายุ → ขายได้เสมอ
 * @param s alias ของตาราง stock_items · @param now placeholder ของเวลาปัจจุบัน (ms) เช่น "?4"
 */
export function sellableWhere(s: string, now: string) {
  return `${s}.status = 'available' AND (${s}.expires_at IS NULL OR ${s}.expires_at > ${now} + COALESCE((SELECT duration_days FROM products WHERE products.id = ${s}.product_id), 0) * ${DAY_MS})`;
}

/** ลำดับการแจก: หมดอายุเร็วสุดก่อน (FEFO) · ไม่มีวันหมดอายุไว้ท้ายสุด · วันเดียวกันเอาที่เติมก่อน */
const FEFO_ORDER = (s: string) => `ORDER BY (${s}.expires_at IS NULL), ${s}.expires_at, ${s}.id`;

/**
 * สต็อกที่ยัง "พร้อมขาย" แต่ระบบจะไม่แจก เพราะอายุเหลือไม่พอ (หรือหมดอายุแล้ว) — แยกตามสินค้า
 * ไว้เตือนแอดมินให้ย้ายไปขายเป็นสินค้าระยะสั้นกว่า หรือปิดทิ้ง
 */
export async function unsellableSummary(productId?: number) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.name, p.duration_days AS days, COUNT(*) AS n,
            SUM(CASE WHEN si.expires_at <= ?1 THEN 1 ELSE 0 END) AS expired
     FROM stock_items si JOIN products p ON p.id = si.product_id
     WHERE si.status = 'available' AND NOT (${sellableWhere("si", "?1")}) ${productId ? "AND p.id = ?2" : ""}
     GROUP BY p.id ORDER BY n DESC LIMIT 20`,
  )
    .bind(Date.now(), ...(productId ? [productId] : []))
    .all<{ id: number; name: string; days: number | null; n: number; expired: number }>();
  return results;
}

async function reserveStock(orderId: number, lines: { productId: number; qty: number; name: string }[]) {
  const now = Date.now();
  const results = await env.DB.batch(
    lines.map((l) =>
      env.DB.prepare(
        `UPDATE stock_items SET status = 'reserved', order_id = ?1
         WHERE id IN (
           SELECT si.id FROM stock_items si
           WHERE si.product_id = ?2 AND ${sellableWhere("si", "?4")}
           ${FEFO_ORDER("si")} LIMIT ?3
         )`,
      ).bind(orderId, l.productId, l.qty, now),
    ),
  );
  const short = lines.filter((l, i) => (results[i].meta.changes ?? 0) < l.qty);
  if (short.length) await releaseStock(orderId);
  return short.map((s) => s.name);
}

async function releaseStock(orderId: number) {
  await env.DB.prepare(
    `UPDATE stock_items SET status = 'available', order_id = NULL WHERE order_id = ? AND status = 'reserved'`,
  )
    .bind(orderId)
    .run();
}

export async function quoteCart(lines: CartLine[]) {
  if (!lines.length) return [];
  const db = getDb();
  const ids = lines.map((l) => l.productId);
  const rows = await db
    .select({
      id: schema.products.id,
      name: schema.products.name,
      slug: schema.products.slug,
      image: schema.products.image,
      price: schema.products.price,
      screenInfo: schema.products.screenInfo,
      durationDays: schema.products.durationDays,
      isActive: schema.products.isActive,
    })
    .from(schema.products)
    .where(inArray(schema.products.id, ids));
  const stock = await stockCounts(ids);
  return lines
    .map((l) => {
      const p = rows.find((r) => r.id === l.productId);
      if (!p || !p.isActive) return null;
      return { ...p, qty: l.qty, stock: stock.get(p.id) ?? 0, lineTotal: p.price * l.qty };
    })
    .filter((x) => x !== null);
}

export async function stockCounts(productIds?: number[]): Promise<Map<number, number>> {
  const now = Date.now();
  const where = productIds?.length ? `AND product_id IN (${productIds.map(() => "?").join(",")})` : "";
  const { results } = await env.DB.prepare(
    `SELECT si.product_id AS id, COUNT(*) AS n FROM stock_items si
     WHERE ${sellableWhere("si", "?1")} ${where.replace("product_id", "si.product_id")}
     GROUP BY si.product_id`,
  )
    .bind(now, ...(productIds ?? []))
    .all<{ id: number; n: number }>();
  return new Map(results.map((r) => [r.id, r.n]));
}

export async function createOrder(input: { email: string; customerId: number; lines: CartLine[]; ip: string }) {
  const settings = await getSettings();
  const quoted = await quoteCart(input.lines);
  if (!quoted.length) return { error: "ไม่มีสินค้าในคำสั่งซื้อ หรือสินค้าปิดการขายแล้ว" } as const;
  const subtotal = quoted.reduce((s, q) => s + q.lineTotal, 0);

  const db = getDb();
  const now = Date.now();
  const token = randomToken(24);
  // เช็คจำนวนออเดอร์ค้างจ่าย + กดซ้ำ แล้ว insert ในคำสั่งเดียว (atomic) — คำขอที่ยิงมาพร้อมกันจะไม่หลุดผ่านทั้งคู่
  const inserted = await env.DB.prepare(
    `INSERT INTO orders (code, token, email, customer_id, subtotal, total, accepted_terms_at, expires_at, ip)
     SELECT ?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7, ?8
     WHERE (SELECT COUNT(*) FROM orders WHERE customer_id = ?4 AND status = 'pending' AND expires_at > ?6) < ?9
       AND NOT EXISTS (SELECT 1 FROM orders WHERE customer_id = ?4 AND status = 'pending' AND expires_at > ?6 AND created_at > ?10)
     RETURNING id`,
  )
    .bind(
      `OD${randomCode(8)}`,
      token,
      input.email,
      input.customerId,
      subtotal,
      now,
      now + settings.orderTimeoutMinutes * 60_000,
      input.ip,
      MAX_PENDING_ORDERS,
      now - DUPLICATE_WINDOW_MS,
    )
    .first<{ id: number }>();

  if (!inserted) {
    const pending = await pendingOrders(input.customerId);
    const recent = pending.at(0);
    if (recent && recent.createdAt > now - DUPLICATE_WINDOW_MS) return { duplicate: recent } as const;
    return {
      error: `คุณมีคำสั่งซื้อที่ยังไม่ได้ชำระ ${pending.length} รายการ กรุณาชำระเงินหรือยกเลิกคำสั่งซื้อเดิมก่อน (คำสั่งซื้อที่ไม่ชำระจะยกเลิกเองเมื่อหมดเวลา)`,
      pending,
    } as const;
  }
  const order = { id: inserted.id, token };

  const short = await reserveStock(
    order.id,
    quoted.map((q) => ({ productId: q.id, qty: q.qty, name: q.name })),
  );
  if (short.length) {
    await db.delete(schema.orders).where(eq(schema.orders.id, order.id));
    return { error: `สินค้าไม่พอ: ${short.join(", ")} กรุณาลดจำนวนหรือลองใหม่` } as const;
  }

  await db.insert(schema.orderItems).values(
    quoted.map((q) => ({
      orderId: order.id,
      productId: q.id,
      productName: q.name,
      qty: q.qty,
      unitPrice: q.price,
    })),
  );
  return { order } as const;
}

/** ออเดอร์ที่ยังไม่ชำระและยังไม่หมดเวลาของลูกค้า (ใหม่สุดก่อน) */
export async function pendingOrders(customerId: number) {
  return getDb()
    .select({ code: schema.orders.code, token: schema.orders.token, total: schema.orders.total, expiresAt: schema.orders.expiresAt, createdAt: schema.orders.createdAt })
    .from(schema.orders)
    .where(and(eq(schema.orders.customerId, customerId), eq(schema.orders.status, "pending"), gt(schema.orders.expiresAt, Date.now())))
    .orderBy(desc(schema.orders.id));
}

/** ลูกค้ายกเลิกออเดอร์ที่ยังไม่ชำระเอง → คืนสต็อกทันที (ไม่แตะออเดอร์ที่ส่งสลิปแล้วหรือชำระแล้ว) */
export async function cancelPendingOrder(orderId: number) {
  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE stock_items SET status = 'available', order_id = NULL
       WHERE order_id = ?1 AND status = 'reserved' AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = 'pending')`,
    ).bind(orderId),
    env.DB.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'`).bind(orderId),
  ]);
  return (res[1].meta.changes ?? 0) > 0;
}

/** เรียกจาก cron และตอนเปิดหน้าออเดอร์: ออเดอร์ค้างจ่ายเกินเวลา → expired + คืนสต็อก */
export async function expireOrders() {
  const now = Date.now();
  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE stock_items SET status = 'available', order_id = NULL
       WHERE status = 'reserved' AND order_id IN (
         SELECT id FROM orders WHERE status = 'pending' AND expires_at < ?)`,
    ).bind(now),
    env.DB.prepare(`UPDATE orders SET status = 'expired' WHERE status = 'pending' AND expires_at < ?`).bind(now),
    env.DB.prepare(`DELETE FROM rate_limits WHERE window_start < ?`).bind(now - 86400_000),
    env.DB.prepare(`DELETE FROM email_otps WHERE expires_at < ?`).bind(now - 86400_000),
    env.DB.prepare(`DELETE FROM customer_sessions WHERE expires_at < ?`).bind(now),
  ]);
  return res[1].meta.changes ?? 0;
}

export async function getOrderByToken(token: string) {
  const db = getDb();
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.token, token)).limit(1);
  if (!order) return null;
  if (order.status === "pending" && order.expiresAt < Date.now()) {
    await expireOrders();
    order.status = "expired";
  }
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id));
  return { order, items };
}

/** ตรวจว่าสต็อกที่จองครบตามจำนวน ถ้าออเดอร์หมดเวลาไปแล้วจะลองจองใหม่ */
async function ensureReserved(orderId: number): Promise<{ ok: true } | { ok: false; missing: string[] }> {
  const db = getDb();
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  const { results } = await env.DB.prepare(
    `SELECT product_id AS id, COUNT(*) AS n FROM stock_items WHERE order_id = ? AND status IN ('reserved','sold') GROUP BY product_id`,
  )
    .bind(orderId)
    .all<{ id: number; n: number }>();
  const have = new Map(results.map((r) => [r.id, r.n]));
  const need = items
    .map((i) => ({ productId: i.productId, qty: i.qty - (have.get(i.productId) ?? 0), name: i.productName }))
    .filter((i) => i.qty > 0);
  if (!need.length) return { ok: true };
  // จองเพิ่มเฉพาะส่วนที่ขาด (ไม่ปล่อยของที่จองไว้แล้ว)
  const now = Date.now();
  const res = await env.DB.batch(
    need.map((l) =>
      env.DB.prepare(
        `UPDATE stock_items SET status = 'reserved', order_id = ?1
         WHERE id IN (SELECT si.id FROM stock_items si WHERE si.product_id = ?2 AND ${sellableWhere("si", "?4")}
           ${FEFO_ORDER("si")} LIMIT ?3)`,
      ).bind(orderId, l.productId, l.qty, now),
    ),
  );
  const missing = need.filter((l, i) => (res[i].meta.changes ?? 0) < l.qty).map((l) => l.name);
  return missing.length ? { ok: false, missing } : { ok: true };
}

/** ทำเครื่องหมายว่าชำระแล้ว + ส่งมอบสต็อก (idempotent) */
export async function markPaid(orderId: number) {
  const reserved = await ensureReserved(orderId);
  if (!reserved.ok) {
    await getDb()
      .update(schema.orders)
      .set({ status: "reviewing", reviewNote: `ชำระแล้วแต่สต็อกไม่พอ: ${reserved.missing.join(", ")} (ต้องเติมสต็อกหรือคืนเงิน)` })
      .where(eq(schema.orders.id, orderId));
    waitUntil(notifyAdmin(`[สต็อกไม่พอ] ออเดอร์ #${orderId} ชำระแล้วแต่สต็อกไม่พอ: ${reserved.missing.join(", ")}`));
    return false;
  }
  const now = Date.now();
  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE products SET sold_count = sold_count + (
         SELECT COALESCE(SUM(qty),0) FROM order_items WHERE order_id = ?1 AND product_id = products.id)
       WHERE id IN (SELECT product_id FROM order_items WHERE order_id = ?1)
         AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status != 'paid')`,
    ).bind(orderId),
    env.DB.prepare(`UPDATE stock_items SET status = 'sold' WHERE order_id = ? AND status = 'reserved'`).bind(orderId),
    env.DB.prepare(
      `UPDATE orders SET status = 'paid', paid_at = ?2, review_note = NULL WHERE id = ?1 AND status != 'paid'`,
    ).bind(orderId, now),
  ]);
  if ((res[2].meta.changes ?? 0) > 0) {
    // ลูกค้าเห็นรหัสทันทีในหน้าออเดอร์ และดูย้อนหลังได้ใน "บัญชีของฉัน" (ไม่ส่งอีเมล)
    const [order] = await getDb().select().from(schema.orders).where(eq(schema.orders.id, orderId));
    waitUntil(notifyAdmin(`[ขายได้] ${order.code} ${formatBaht(order.total)} (${order.email})`));
  }
  return true;
}

export async function cancelOrder(orderId: number) {
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE stock_items SET status = 'available', order_id = NULL WHERE order_id = ? AND status = 'reserved'`,
    ).bind(orderId),
    env.DB.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ? AND status != 'paid'`).bind(orderId),
  ]);
}

export type SlipSubmitResult =
  | { status: "paid" }
  | { status: "reviewing"; message: string }
  | { status: "failed"; message: string };

export async function submitSlip(
  order: typeof schema.orders.$inferSelect,
  file: File,
): Promise<SlipSubmitResult> {
  const db = getDb();
  const settings = await getSettings();
  let slipKey: string;
  try {
    slipKey = await putImage(`slips/${order.id}`, file, 4 * 1024 * 1024);
  } catch (e) {
    return { status: "failed", message: (e as Error).message };
  }

  const check = await verifySlip(file, { amount: order.total, createdAt: order.createdAt, settings });

  const record = {
    orderId: order.id,
    slipKey,
    amount: check.amount ?? null,
    result: check.result,
    reason: check.result === "passed" ? null : check.reason,
    raw: check.raw,
    // เก็บ transRef เฉพาะสลิปที่อาจเป็นการชำระจริง เพื่อให้ UNIQUE กันสลิปซ้ำ
    transRef: check.result === "failed" ? null : (check.transRef ?? null),
  };
  try {
    await db.insert(schema.payments).values(record);
  } catch (e) {
    if (isUniqueError(e)) {
      // สลิปนี้เคยใช้ชำระแล้ว — บันทึกไว้ (โดยไม่ใส่ transRef) ให้แอดมินเห็นในประวัติ และรูปไม่ค้างแบบไม่มีเจ้าของ
      await db.insert(schema.payments).values({ ...record, transRef: null, result: "failed", reason: "สลิปนี้ถูกใช้ไปแล้ว" });
      return { status: "failed", message: "สลิปนี้ถูกใช้ไปแล้ว" };
    }
    throw e;
  }

  if (check.result === "passed") {
    const ok = await markPaid(order.id);
    return ok
      ? { status: "paid" }
      : { status: "reviewing", message: "ได้รับเงินแล้ว แต่สินค้าหมดชั่วคราว ร้านจะติดต่อกลับโดยเร็ว" };
  }
  if (check.result === "failed") {
    return { status: "failed", message: check.reason };
  }
  await db
    .update(schema.orders)
    .set({ status: "reviewing", reviewNote: check.reason })
    .where(and(eq(schema.orders.id, order.id), inArray(schema.orders.status, ["pending", "expired"])));
  waitUntil(notifyAdmin(`[รอตรวจสลิป] ออเดอร์ ${order.code} รอตรวจสลิป: ${check.reason}`));
  return { status: "reviewing", message: "ได้รับสลิปแล้ว กำลังให้เจ้าหน้าที่ตรวจสอบ ปกติไม่เกิน 15 นาที" };
}

export async function getDelivery(orderId: number) {
  const rows = await getDb()
    .select({
      id: schema.stockItems.id,
      payload: schema.stockItems.payload,
      expiresAt: schema.stockItems.expiresAt,
      productName: schema.products.name,
      screenInfo: schema.products.screenInfo,
      durationDays: schema.products.durationDays,
      categoryName: schema.categories.name,
    })
    .from(schema.stockItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.stockItems.productId))
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(and(eq(schema.stockItems.orderId, orderId), eq(schema.stockItems.status, "sold")))
    .orderBy(schema.categories.sortOrder, schema.stockItems.id);
  return Promise.all(
    rows.map(async ({ payload, categoryName, ...r }) => ({
      ...r,
      categoryName: categoryName ?? "อื่น ๆ",
      credential: await decryptJson<Credential>(payload),
    })),
  );
}

