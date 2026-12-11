/**
 * เชื่อมแอปร้านกับ Worker กลาง (control/) — โควตาเช็คสลิป, พื้นที่เก็บรูป, สถานะแพ็กเกจ
 * เปิดใช้เมื่อตั้งค่า CONTROL_URL (vars) และ SHOP_API_KEY (secret) ครบ
 * ถ้า Worker กลางล่ม: เช็คสลิปจะตกไปเป็น "รอแอดมินตรวจ" ส่วนการอัปโหลดรูปไม่ถูกบล็อก
 */
import { env } from "cloudflare:workers";
import { rawDb } from "~/db/client.server";
import {
  CONTROL_ERROR_TEXT,
  type ShopStatus,
  type StorageReport,
  type VerifyResponse,
} from "../../shared/control-api";
import type { ProviderResult } from "../../shared/slip-providers";

const cenv = env as unknown as { CONTROL_URL?: string; SHOP_API_KEY?: string };

export function controlEnabled() {
  return !!(cenv.CONTROL_URL && cenv.SHOP_API_KEY);
}

function controlFetch(path: string, init: RequestInit = {}) {
  const url = new URL(path, cenv.CONTROL_URL).toString();
  return fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${cenv.SHOP_API_KEY}` },
    signal: AbortSignal.timeout(20_000),
  });
}

/* ------------------------------ เช็คสลิป ------------------------------ */

export async function verifyViaControl(file: File): Promise<ProviderResult> {
  if (!controlEnabled()) return { kind: "error", reason: "ยังไม่ได้ตั้งค่า CONTROL_URL / SHOP_API_KEY", raw: "", billable: false };
  let body: VerifyResponse;
  try {
    const form = new FormData();
    form.append("image", file);
    const res = await controlFetch("/api/slip/verify", { method: "POST", body: form });
    body = (await res.json()) as VerifyResponse;
  } catch (e) {
    return { kind: "error", reason: `เชื่อมต่อระบบกลางไม่ได้: ${String(e)}`, raw: "", billable: false };
  }
  if (!body.ok) {
    // โควตาหมด/ถูกระงับ → ให้แอดมินร้านตรวจสลิปเอง (ลูกค้าไม่ค้าง)
    return { kind: "error", reason: CONTROL_ERROR_TEXT[body.error] ?? body.message, raw: JSON.stringify(body), billable: false };
  }
  // ยอดใช้ล่าสุดมากับผลตรวจ → อัปเดต cache ให้กล่อง "การใช้งานแพ็กเกจ" ไม่ต้องรอ 5 นาที
  const { used, limit } = body.usage;
  await patchCachedStatus((s) => ({ ...s, slip: { ...s.slip, used, limit } })).catch(() => {});
  return body.result;
}

/* --------------------------- สถานะแพ็กเกจ (cache) --------------------------- */

const STATUS_KEY = "_control_status";
const STATUS_TTL = 5 * 60_000;
type Cached = { fetchedAt: number; status: ShopStatus };

async function readCache(): Promise<Cached | null> {
  const row = await rawDb().prepare("SELECT value FROM settings WHERE key = ?").bind(STATUS_KEY).first<{ value: string }>();
  if (!row) return null;
  try {
    return JSON.parse(row.value) as Cached;
  } catch {
    return null;
  }
}

async function writeCache(c: Cached) {
  await rawDb()
    .prepare("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2")
    .bind(STATUS_KEY, JSON.stringify(c))
    .run();
}

async function patchCachedStatus(fn: (s: ShopStatus) => ShopStatus) {
  const c = await readCache();
  if (c) await writeCache({ ...c, status: fn(c.status) });
}

/** สถานะแพ็กเกจจาก Worker กลาง (cache 5 นาที) — คืน null ถ้าไม่ได้เชื่อมต่อหรือยังไม่เคยดึงได้ */
export async function getShopStatus(opts: { fresh?: boolean } = {}): Promise<ShopStatus | null> {
  if (!controlEnabled()) return null;
  const cached = await readCache();
  if (cached && !opts.fresh && Date.now() - cached.fetchedAt < STATUS_TTL) return cached.status;
  try {
    const res = await controlFetch("/api/shop/status");
    if (!res.ok) return cached?.status ?? null;
    const status = (await res.json()) as ShopStatus;
    await writeCache({ fetchedAt: Date.now(), status });
    return status;
  } catch {
    return cached?.status ?? null; // ระบบกลางล่ม → ใช้ค่าเก่าไปก่อน
  }
}

/* ------------------------------ พื้นที่เก็บรูป ------------------------------ */

const BYTES_KEY = "_storage_bytes";
const OBJECTS_KEY = "_storage_objects";

export async function getStorageUsage(): Promise<StorageReport> {
  const { results } = await rawDb()
    .prepare("SELECT key, value FROM settings WHERE key IN (?1, ?2)")
    .bind(BYTES_KEY, OBJECTS_KEY)
    .all<{ key: string; value: string }>();
  const get = (k: string) => Math.max(0, Number(results.find((r) => r.key === k)?.value) || 0);
  return { bytes: get(BYTES_KEY), objectCount: get(OBJECTS_KEY) };
}

/** ยังไม่เคยนับพื้นที่ (ร้านเดิมที่เพิ่งอัปเดตโค้ด) → cron จะนับขนาดจริงให้รอบแรก */
export async function storageCounterReady() {
  const row = await rawDb().prepare("SELECT 1 AS x FROM settings WHERE key = ?").bind(BYTES_KEY).first();
  return !!row;
}

/** บวก/ลบยอดใช้พื้นที่ (เรียกตอนอัป/ลบไฟล์ใน R2) */
export async function addStorageUsage(bytes: number, objects: number) {
  const sql =
    "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = CAST(MAX(CAST(value AS INTEGER) + ?2, 0) AS TEXT)";
  const db = rawDb();
  await db.batch([db.prepare(sql).bind(BYTES_KEY, Math.round(bytes)), db.prepare(sql).bind(OBJECTS_KEY, objects)]);
}

/** นับขนาดจริงทั้ง bucket (แก้ยอดที่อาจคลาดเคลื่อน เช่น ไฟล์ที่ถูกลบนอกระบบ) */
export async function recountStorage(): Promise<StorageReport> {
  let bytes = 0;
  let objectCount = 0;
  let cursor: string | undefined;
  do {
    const page = await env.BUCKET.list({ cursor, limit: 1000 });
    for (const o of page.objects) {
      bytes += o.size;
      objectCount++;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const db = rawDb();
  const set = "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2";
  await db.batch([db.prepare(set).bind(BYTES_KEY, String(bytes)), db.prepare(set).bind(OBJECTS_KEY, String(objectCount))]);
  return { bytes, objectCount };
}

/** ส่งยอดใช้พื้นที่ไปให้ Worker กลาง (cron) */
export async function reportStorage(usage: StorageReport) {
  if (!controlEnabled()) return;
  await controlFetch("/api/storage/report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(usage),
  });
}

/**
 * กันอัปโหลดเกินลิมิตพื้นที่ของแพ็กเกจ — ใช้กับรูปที่ร้านอัปเอง (สินค้า/หมวดหมู่)
 * ไม่ใช้กับสลิปและรูปแจ้งปัญหาของลูกค้า เพื่อไม่ให้การขายสะดุด
 */
export async function assertStorageQuota(addBytes: number) {
  const status = await getShopStatus();
  const limit = status?.storage.limitBytes ?? 0;
  if (!limit) return;
  const { bytes } = await getStorageUsage();
  if (bytes + addBytes > limit) {
    const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
    throw new Error(`พื้นที่เก็บรูปของร้านเต็มแล้ว (${mb(bytes)}/${mb(limit)} MB) กรุณาลบรูปที่ไม่ใช้ หรือติดต่อผู้ดูแลระบบเพื่อเพิ่มพื้นที่`);
  }
}
