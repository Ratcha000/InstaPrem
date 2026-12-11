/** คำสั่ง SQL ของ Worker กลาง (D1) */
import { thaiMonth } from "../../shared/control-api";

export type Shop = {
  id: string;
  name: string;
  domain: string;
  api_key_hash: string;
  plan: string;
  slip_quota_monthly: number;
  storage_quota_bytes: number;
  expires_at: number | null;
  status: "active" | "suspended";
  note: string;
  created_at: number;
};

export type ShopOverview = Shop & {
  slip_used: number;
  slip_extra: number;
  storage_bytes: number | null;
  storage_objects: number | null;
  storage_reported_at: number | null;
};

/** แพ็กเกจสำเร็จรูป — เลือกตอนเพิ่มร้านแล้วปรับตัวเลขทีหลังได้ (0 = ไม่จำกัด) */
export const PLANS: Record<string, { label: string; slipQuota: number; storageMB: number }> = {
  basic: { label: "Basic", slipQuota: 300, storageMB: 200 },
  pro: { label: "Pro", slipQuota: 1500, storageMB: 1000 },
  unlimited: { label: "Unlimited", slipQuota: 0, storageMB: 0 },
};

export async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newApiKey(shopId: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const rand = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);
  return `shp_${shopId}_${rand}`;
}

export async function shopByApiKey(db: D1Database, key: string) {
  return db.prepare("SELECT * FROM shops WHERE api_key_hash = ?").bind(await sha256Hex(key)).first<Shop>();
}

export async function getShop(db: D1Database, id: string) {
  return db.prepare("SELECT * FROM shops WHERE id = ?").bind(id).first<Shop>();
}

export async function listShops(db: D1Database, month = thaiMonth()) {
  const { results } = await db
    .prepare(
      `SELECT s.*, COALESCE(u.used, 0) AS slip_used, COALESCE(u.extra, 0) AS slip_extra,
              r.bytes AS storage_bytes, r.object_count AS storage_objects, r.reported_at AS storage_reported_at
       FROM shops s
       LEFT JOIN slip_usage u ON u.shop_id = s.id AND u.month = ?
       LEFT JOIN storage_reports r ON r.shop_id = s.id
       ORDER BY s.created_at`,
    )
    .bind(month)
    .all<ShopOverview>();
  return results;
}

export async function createShop(
  db: D1Database,
  input: { id: string; name: string; domain?: string; plan: string; slipQuota: number; storageBytes: number; expiresAt: number | null },
) {
  const apiKey = newApiKey(input.id);
  await db
    .prepare(
      `INSERT INTO shops (id, name, domain, api_key_hash, plan, slip_quota_monthly, storage_quota_bytes, expires_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    )
    .bind(input.id, input.name, input.domain ?? "", await sha256Hex(apiKey), input.plan, input.slipQuota, input.storageBytes, input.expiresAt, Date.now())
    .run();
  return apiKey;
}

export async function rotateApiKey(db: D1Database, id: string) {
  const apiKey = newApiKey(id);
  await db.prepare("UPDATE shops SET api_key_hash = ? WHERE id = ?").bind(await sha256Hex(apiKey), id).run();
  return apiKey;
}

export async function updateShop(
  db: D1Database,
  id: string,
  v: Pick<Shop, "name" | "domain" | "plan" | "slip_quota_monthly" | "storage_quota_bytes" | "expires_at" | "status" | "note">,
) {
  await db
    .prepare(
      `UPDATE shops SET name = ?, domain = ?, plan = ?, slip_quota_monthly = ?, storage_quota_bytes = ?, expires_at = ?, status = ?, note = ?
       WHERE id = ?`,
    )
    .bind(v.name, v.domain, v.plan, v.slip_quota_monthly, v.storage_quota_bytes, v.expires_at, v.status, v.note, id)
    .run();
}

/* -------------------------------- โควตาสลิป -------------------------------- */

export async function slipUsage(db: D1Database, shop: Shop, month = thaiMonth()) {
  const row = await db
    .prepare("SELECT used, extra FROM slip_usage WHERE shop_id = ? AND month = ?")
    .bind(shop.id, month)
    .first<{ used: number; extra: number }>();
  return { used: row?.used ?? 0, limit: slipLimit(shop, row?.extra ?? 0) };
}

/** 0 = ไม่จำกัด */
function slipLimit(shop: Shop, extra: number) {
  return shop.slip_quota_monthly > 0 ? shop.slip_quota_monthly + extra : 0;
}

/**
 * จองโควตา 1 ครั้งแบบ atomic (UPDATE ... WHERE used < limit)
 * คืน null เมื่อโควตาหมด — request ที่มาพร้อมกันตอนเหลือ 1 จะผ่านแค่ตัวเดียว
 */
export async function reserveSlip(db: D1Database, shop: Shop, month = thaiMonth()) {
  await db.prepare("INSERT OR IGNORE INTO slip_usage (shop_id, month) VALUES (?, ?)").bind(shop.id, month).run();
  const row = await db
    .prepare(
      `UPDATE slip_usage SET used = used + 1
       WHERE shop_id = ?1 AND month = ?2 AND (?3 = 0 OR used < ?3 + extra)
       RETURNING used, extra`,
    )
    .bind(shop.id, month, shop.slip_quota_monthly)
    .first<{ used: number; extra: number }>();
  return row ? { used: row.used, limit: slipLimit(shop, row.extra) } : null;
}

/** คืนโควตา (ผู้ให้บริการล่ม/ปัญหาฝั่งระบบ ไม่ใช่ความผิดของร้าน) */
export async function refundSlip(db: D1Database, shop: Shop, month = thaiMonth()) {
  await db.prepare("UPDATE slip_usage SET used = MAX(used - 1, 0) WHERE shop_id = ? AND month = ?").bind(shop.id, month).run();
}

/** เติมโควตาให้เฉพาะเดือนนี้ */
export async function topupSlip(db: D1Database, shopId: string, amount: number, month = thaiMonth()) {
  await db
    .prepare(
      `INSERT INTO slip_usage (shop_id, month, used, extra) VALUES (?1, ?2, 0, ?3)
       ON CONFLICT (shop_id, month) DO UPDATE SET extra = MAX(extra + ?3, 0)`,
    )
    .bind(shopId, month, amount)
    .run();
}

export async function logSlip(
  db: D1Database,
  e: { shopId: string; kind: string; billed: boolean; transRef?: string | null; reason?: string | null },
) {
  await db
    .prepare("INSERT INTO slip_logs (shop_id, ts, kind, billed, trans_ref, reason) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(e.shopId, Date.now(), e.kind, e.billed ? 1 : 0, e.transRef ?? null, e.reason ?? null)
    .run();
}

export async function recentLogs(db: D1Database, shopId: string, limit = 100) {
  const { results } = await db
    .prepare("SELECT ts, kind, billed, trans_ref, reason FROM slip_logs WHERE shop_id = ? ORDER BY id DESC LIMIT ?")
    .bind(shopId, limit)
    .all<{ ts: number; kind: string; billed: number; trans_ref: string | null; reason: string | null }>();
  return results;
}

/** ยอดรายเดือนย้อนหลัง (ใช้ดูประวัติ/คิดเงิน) */
export async function usageHistory(db: D1Database, shopId: string) {
  const { results } = await db
    .prepare("SELECT month, used, extra FROM slip_usage WHERE shop_id = ? ORDER BY month DESC LIMIT 12")
    .bind(shopId)
    .all<{ month: string; used: number; extra: number }>();
  return results;
}

/* -------------------------------- พื้นที่ -------------------------------- */

export async function saveStorageReport(db: D1Database, shopId: string, bytes: number, objectCount: number) {
  await db
    .prepare(
      `INSERT INTO storage_reports (shop_id, bytes, object_count, reported_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (shop_id) DO UPDATE SET bytes = ?2, object_count = ?3, reported_at = ?4`,
    )
    .bind(shopId, bytes, objectCount, Date.now())
    .run();
}

export async function storageReport(db: D1Database, shopId: string) {
  return db
    .prepare("SELECT bytes, object_count, reported_at FROM storage_reports WHERE shop_id = ?")
    .bind(shopId)
    .first<{ bytes: number; object_count: number; reported_at: number }>();
}

/* ------------------------------ rate limit ------------------------------ */

/** คืน true ถ้ายังไม่เกิน max ครั้งใน windowMs */
export async function hit(db: D1Database, key: string, max: number, windowMs: number) {
  const now = Date.now();
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN window_start < ?2 - ?3 THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start < ?2 - ?3 THEN ?2 ELSE window_start END
       RETURNING count`,
    )
    .bind(key, now, windowMs)
    .first<{ count: number }>();
  return (row?.count ?? 0) <= max;
}
