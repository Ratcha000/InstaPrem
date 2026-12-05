import { env, waitUntil } from "cloudflare:workers";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { decryptJson, randomCode, randomToken } from "./crypto.server";
import { orderPaidEmail, sendEmail } from "./email.server";
import { formatBaht } from "./money";
import { notifyAdmin } from "./notify.server";
import { getSettings } from "./settings.server";
import { verifySlip } from "./slip.server";
import { putImage } from "./storage.server";

export const MAX_QTY_PER_ITEM = 10;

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
async function reserveStock(orderId: number, lines: { productId: number; qty: number; name: string }[]) {
  const now = Date.now();
  const results = await env.DB.batch(
    lines.map((l) =>
      env.DB.prepare(
        `UPDATE stock_items SET status = 'reserved', order_id = ?1
         WHERE id IN (
           SELECT id FROM stock_items
           WHERE product_id = ?2 AND status = 'available' AND (expires_at IS NULL OR expires_at > ?4)
           ORDER BY id LIMIT ?3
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
    `SELECT product_id AS id, COUNT(*) AS n FROM stock_items
     WHERE status = 'available' AND (expires_at IS NULL OR expires_at > ?) ${where}
     GROUP BY product_id`,
  )
    .bind(now, ...(productIds ?? []))
    .all<{ id: number; n: number }>();
  return new Map(results.map((r) => [r.id, r.n]));
}

export async function createOrder(input: { email: string; lines: CartLine[]; ip: string }) {
  const settings = await getSettings();
  const quoted = await quoteCart(input.lines);
  if (!quoted.length) return { error: "ไม่มีสินค้าในคำสั่งซื้อ หรือสินค้าปิดการขายแล้ว" } as const;
  const subtotal = quoted.reduce((s, q) => s + q.lineTotal, 0);

  const db = getDb();
  const [order] = await db
    .insert(schema.orders)
    .values({
      code: `OD${randomCode(8)}`,
      token: randomToken(24),
      email: input.email,
      subtotal,
      total: subtotal,
      acceptedTermsAt: Date.now(),
      expiresAt: Date.now() + settings.orderTimeoutMinutes * 60_000,
      ip: input.ip,
    })
    .returning();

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
         WHERE id IN (SELECT id FROM stock_items WHERE product_id = ?2 AND status = 'available'
           AND (expires_at IS NULL OR expires_at > ?4) ORDER BY id LIMIT ?3)`,
      ).bind(orderId, l.productId, l.qty, now),
    ),
  );
  const missing = need.filter((l, i) => (res[i].meta.changes ?? 0) < l.qty).map((l) => l.name);
  return missing.length ? { ok: false, missing } : { ok: true };
}

/** ทำเครื่องหมายว่าชำระแล้ว + ส่งมอบสต็อก (idempotent) */
export async function markPaid(orderId: number, origin: string) {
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
    const [order] = await getDb().select().from(schema.orders).where(eq(schema.orders.id, orderId));
    const settings = await getSettings();
    const url = `${origin}/order/${order.token}`;
    waitUntil(
      Promise.allSettled([
        sendEmail(orderPaidEmail(settings.shopName, order.email, order.code, url)),
        notifyAdmin(`[ขายได้] ${order.code} ${formatBaht(order.total)} (${order.email})`),
      ]),
    );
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
  origin: string,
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
    if (String(e).includes("UNIQUE")) {
      await db.insert(schema.payments).values({ ...record, transRef: null, result: "failed", reason: "สลิปนี้ถูกใช้ไปแล้ว" });
      return { status: "failed", message: "สลิปนี้ถูกใช้ไปแล้ว" };
    }
    throw e;
  }

  if (check.result === "passed") {
    const ok = await markPaid(order.id, origin);
    return ok
      ? { status: "paid" }
      : { status: "reviewing", message: "ได้รับเงินแล้ว แต่สินค้าหมดชั่วคราว ร้านจะติดต่อกลับทางอีเมล" };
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
    })
    .from(schema.stockItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.stockItems.productId))
    .where(and(eq(schema.stockItems.orderId, orderId), eq(schema.stockItems.status, "sold")))
    .orderBy(schema.stockItems.id);
  return Promise.all(
    rows.map(async ({ payload, ...r }) => ({ ...r, credential: await decryptJson<Credential>(payload) })),
  );
}

export async function ordersByEmail(email: string) {
  return getDb()
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.email, email))
    .orderBy(desc(schema.orders.id))
    .limit(100);
}
