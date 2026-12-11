/** API ที่แอปร้านเรียก (/api/*) — ดูสัญญาใน shared/control-api.ts */
import {
  CONTROL_ERROR_TEXT,
  thaiMonth,
  type ControlErrorCode,
  type ShopStatus,
  type VerifyResponse,
} from "../../shared/control-api";
import { callProvider, type SlipProvider } from "../../shared/slip-providers";
import {
  PLANS,
  createShop,
  getShop,
  logSlip,
  refundSlip,
  reserveSlip,
  saveStorageReport,
  shopByApiKey,
  slipUsage,
  storageReport,
  type Shop,
} from "./db";
import type { ControlEnv } from "./env";
import { safeEqual } from "./session";

const MAX_SLIP_BYTES = 4 * 1024 * 1024;
export const SHOP_ID_RE = /^[a-z0-9][a-z0-9-]{2,31}$/;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

const fail = (error: ControlErrorCode, status: number, message = CONTROL_ERROR_TEXT[error]) =>
  json({ ok: false, error, message }, status);

function bearer(request: Request) {
  const h = request.headers.get("Authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

export async function handleApi(request: Request, env: ControlEnv, path: string): Promise<Response> {
  if (path === "/api/admin/shops" && request.method === "POST") return adminCreateShop(request, env);

  const key = bearer(request);
  const shop = key ? await shopByApiKey(env.CONTROL_DB, key) : null;
  if (!shop) return fail("unauthorized", 401);

  if (path === "/api/slip/verify" && request.method === "POST") return verify(request, env, shop);
  if (path === "/api/shop/status" && request.method === "GET") return json(await shopStatus(env, shop));
  if (path === "/api/storage/report" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as { bytes?: unknown; objectCount?: unknown } | null;
    const bytes = Number(body?.bytes);
    const objects = Number(body?.objectCount);
    if (!Number.isFinite(bytes) || bytes < 0 || !Number.isFinite(objects) || objects < 0) return fail("bad_request", 400);
    await saveStorageReport(env.CONTROL_DB, shop.id, Math.round(bytes), Math.round(objects));
    return json({ ok: true });
  }
  return json({ ok: false, error: "not_found" }, 404);
}

/** เหตุที่ร้านใช้บริการไม่ได้ (null = ใช้ได้) */
export function blockedReason(shop: Shop, now = Date.now()): ControlErrorCode | null {
  if (shop.status === "suspended") return "suspended";
  if (shop.expires_at != null && shop.expires_at < now) return "expired";
  return null;
}

async function verify(request: Request, env: ControlEnv, shop: Shop): Promise<Response> {
  const blocked = blockedReason(shop);
  if (blocked) return fail(blocked, 403);

  const form = await request.formData().catch(() => null);
  const file = form?.get("image");
  if (!(file instanceof File) || !file.size) return fail("bad_request", 400, "ไม่พบไฟล์สลิป");
  if (file.size > MAX_SLIP_BYTES) return fail("bad_request", 400, "ไฟล์ใหญ่เกินไป (สูงสุด 4MB)");

  const db = env.CONTROL_DB;
  const month = thaiMonth();
  const reserved = await reserveSlip(db, shop, month);
  if (!reserved) {
    await logSlip(db, { shopId: shop.id, kind: "quota_exceeded", billed: false });
    return fail("quota_exceeded", 402);
  }

  const provider = (env.SLIP_PROVIDER ?? "thunder") as SlipProvider;
  const apiKey = provider === "easyslip" ? env.EASYSLIP_API_KEY : env.THUNDER_API_KEY;
  const result = await callProvider(provider, file, apiKey);

  const billed = !(result.kind === "error" && !result.billable);
  let used = reserved.used;
  if (!billed) {
    await refundSlip(db, shop, month);
    used = Math.max(0, used - 1);
  }
  await logSlip(db, {
    shopId: shop.id,
    kind: result.kind,
    billed,
    transRef: result.kind === "slip" ? result.slip.transRef : null,
    reason: result.kind === "bad" || result.kind === "error" ? result.reason : null,
  });
  const body: VerifyResponse = { ok: true, result, usage: { used, limit: reserved.limit } };
  return json(body);
}

export async function shopStatus(env: ControlEnv, shop: Shop): Promise<ShopStatus> {
  const month = thaiMonth();
  const [usage, storage] = await Promise.all([slipUsage(env.CONTROL_DB, shop, month), storageReport(env.CONTROL_DB, shop.id)]);
  return {
    ok: true,
    shopId: shop.id,
    name: shop.name,
    plan: PLANS[shop.plan]?.label ?? shop.plan,
    status: shop.status,
    expiresAt: shop.expires_at,
    slip: { month, used: usage.used, limit: usage.limit },
    storage: {
      usedBytes: storage?.bytes ?? 0,
      objectCount: storage?.object_count ?? 0,
      limitBytes: shop.storage_quota_bytes,
      reportedAt: storage?.reported_at ?? null,
    },
  };
}

/**
 * ลงทะเบียนร้านจากสคริปต์ (scripts/new-shop.mjs) — Authorization: Bearer <ADMIN_API_TOKEN>
 * body: { id, name, domain?, plan? } → { ok, shopId, apiKey }  (apiKey แสดงครั้งเดียว)
 */
async function adminCreateShop(request: Request, env: ControlEnv): Promise<Response> {
  const token = bearer(request);
  if (!env.ADMIN_API_TOKEN || !token || !(await safeEqual(token, env.ADMIN_API_TOKEN))) return fail("unauthorized", 401);
  const body = (await request.json().catch(() => null)) as { id?: string; name?: string; domain?: string; plan?: string } | null;
  const id = String(body?.id ?? "").trim();
  const name = String(body?.name ?? "").trim();
  const plan = PLANS[body?.plan ?? "basic"] ? (body?.plan ?? "basic") : "basic";
  if (!SHOP_ID_RE.test(id) || !name) return fail("bad_request", 400, "ต้องมี id (a-z, 0-9, -) และ name");
  if (await getShop(env.CONTROL_DB, id)) return fail("bad_request", 409, `มีร้าน ${id} อยู่แล้ว`);
  const p = PLANS[plan];
  const apiKey = await createShop(env.CONTROL_DB, {
    id,
    name,
    domain: body?.domain ?? "",
    plan,
    slipQuota: p.slipQuota,
    storageBytes: p.storageMB * 1024 * 1024,
    expiresAt: null,
  });
  return json({ ok: true, shopId: id, apiKey });
}
