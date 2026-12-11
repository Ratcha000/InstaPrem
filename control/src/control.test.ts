import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "./index";
import { createShop, getShop, reserveSlip, topupSlip } from "./db";
import type { ControlEnv } from "./env";
import { testD1 } from "./test-d1";
import type { ShopStatus, VerifyResponse } from "../../shared/control-api";

let env: ControlEnv;
let apiKey: string;
const exec = (worker as { fetch: (r: Request, e: ControlEnv) => Promise<Response> }).fetch;

beforeEach(async () => {
  env = { CONTROL_DB: testD1(), SLIP_PROVIDER: "thunder", THUNDER_API_KEY: "tk", ADMIN_PASSWORD: "pw", SESSION_SECRET: "s", ADMIN_API_TOKEN: "admintok" };
  apiKey = await createShop(env.CONTROL_DB, { id: "shop-a", name: "ร้าน A", plan: "basic", slipQuota: 2, storageBytes: 10 * 1024 * 1024, expiresAt: null });
});
afterEach(() => vi.unstubAllGlobals());

function verifyReq(key = apiKey) {
  const form = new FormData();
  form.append("image", new File([new Uint8Array([1, 2, 3])], "slip.png", { type: "image/png" }));
  return new Request("https://control.test/api/slip/verify", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
}

function thunderReturns(status: number, body: unknown) {
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", f);
  return f;
}
const thunderOk = { success: true, data: { isDuplicate: false, rawSlip: { transRef: "T1", date: "2026-12-05T10:03:00+07:00", amount: { amount: 99 } } } };

describe("โควตาสลิป", () => {
  it("นับโควตาและหยุดเมื่อครบ (402) โดยไม่เรียกผู้ให้บริการ", async () => {
    const f = thunderReturns(200, thunderOk);
    const r1 = (await (await exec(verifyReq(), env)).json()) as VerifyResponse;
    const r2 = (await (await exec(verifyReq(), env)).json()) as VerifyResponse;
    expect(r1.ok && r1.usage).toEqual({ used: 1, limit: 2 });
    expect(r2.ok && r2.result.kind).toBe("slip");
    const res3 = await exec(verifyReq(), env);
    expect(res3.status).toBe(402);
    expect(((await res3.json()) as VerifyResponse).ok).toBe(false);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("request พร้อมกันตอนเหลือ 1 → ผ่านแค่ 1", async () => {
    const shop = (await getShop(env.CONTROL_DB, "shop-a"))!;
    await reserveSlip(env.CONTROL_DB, shop);
    const results = await Promise.all([reserveSlip(env.CONTROL_DB, shop), reserveSlip(env.CONTROL_DB, shop), reserveSlip(env.CONTROL_DB, shop)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("ผู้ให้บริการล่ม (5xx / เชื่อมต่อไม่ได้) → ไม่กินโควตา", async () => {
    thunderReturns(503, { success: false, error: { code: "INTERNAL_ERROR", message: "x" } });
    const r = (await (await exec(verifyReq(), env)).json()) as VerifyResponse;
    expect(r.ok && r.result.kind).toBe("error");
    expect(r.ok && r.usage.used).toBe(0);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network"); }));
    const r2 = (await (await exec(verifyReq(), env)).json()) as VerifyResponse;
    expect(r2.ok && r2.usage.used).toBe(0);
  });

  it("key ของเราโควตาหมดที่ผู้ให้บริการ → ไม่กินโควตาร้าน", async () => {
    thunderReturns(429, { success: false, error: { code: "QUOTA_EXCEEDED", message: "x" } });
    const r = (await (await exec(verifyReq(), env)).json()) as VerifyResponse;
    expect(r.ok && r.usage.used).toBe(0);
  });

  it("สลิปผิด (ไม่พบ QR) → นับโควตา", async () => {
    thunderReturns(400, { success: false, error: { code: "SLIP_NOT_FOUND", message: "x" } });
    const r = (await (await exec(verifyReq(), env)).json()) as VerifyResponse;
    expect(r.ok && r.result.kind).toBe("bad");
    expect(r.ok && r.usage.used).toBe(1);
  });

  it("เติมโควตาเดือนนี้ → ใช้ต่อได้", async () => {
    thunderReturns(200, thunderOk);
    await exec(verifyReq(), env);
    await exec(verifyReq(), env);
    expect((await exec(verifyReq(), env)).status).toBe(402);
    await topupSlip(env.CONTROL_DB, "shop-a", 1);
    const r = (await (await exec(verifyReq(), env)).json()) as VerifyResponse;
    expect(r.ok && r.usage).toEqual({ used: 3, limit: 3 });
  });

  it("โควตา 0 = ไม่จำกัด", async () => {
    const key = await createShop(env.CONTROL_DB, { id: "shop-u", name: "U", plan: "unlimited", slipQuota: 0, storageBytes: 0, expiresAt: null });
    thunderReturns(200, thunderOk);
    for (let i = 0; i < 5; i++) expect((await exec(verifyReq(key), env)).status).toBe(200);
  });
});

describe("สิทธิ์ร้าน", () => {
  it("key ผิด → 401", async () => {
    expect((await exec(verifyReq("shp_x_wrong"), env)).status).toBe(401);
  });

  it("ร้านถูกระงับ / หมดอายุ → 403", async () => {
    await env.CONTROL_DB.prepare("UPDATE shops SET status = 'suspended'").run();
    const r = await exec(verifyReq(), env);
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: string }).error).toBe("suspended");
    await env.CONTROL_DB.prepare("UPDATE shops SET status = 'active', expires_at = ?").bind(Date.now() - 1000).run();
    const r2 = await exec(verifyReq(), env);
    expect(((await r2.json()) as { error: string }).error).toBe("expired");
  });
});

describe("สถานะ + พื้นที่", () => {
  it("รายงานพื้นที่แล้วอ่านกลับได้จาก /api/shop/status", async () => {
    const auth = { Authorization: `Bearer ${apiKey}` };
    const rep = await exec(
      new Request("https://control.test/api/storage/report", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ bytes: 5000, objectCount: 3 }) }),
      env,
    );
    expect(rep.status).toBe(200);
    const st = (await (await exec(new Request("https://control.test/api/shop/status", { headers: auth }), env)).json()) as ShopStatus;
    expect(st.storage).toMatchObject({ usedBytes: 5000, objectCount: 3, limitBytes: 10 * 1024 * 1024 });
    expect(st.slip).toMatchObject({ used: 0, limit: 2 });
  });

  it("รายงานค่าติดลบ → 400", async () => {
    const r = await exec(
      new Request("https://control.test/api/storage/report", { method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ bytes: -1, objectCount: 0 }) }),
      env,
    );
    expect(r.status).toBe(400);
  });
});

describe("แดชบอร์ด", () => {
  it("ยังไม่ล็อกอิน → ไปหน้า login, รหัสถูก → ได้ cookie แล้วเข้าได้", async () => {
    expect((await exec(new Request("https://control.test/admin"), env)).headers.get("Location")).toBe("/admin/login");
    const bad = await exec(new Request("https://control.test/admin/login", { method: "POST", body: new URLSearchParams({ password: "nope" }) }), env);
    expect(bad.status).toBe(401);
    const ok = await exec(new Request("https://control.test/admin/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) }), env);
    const cookie = ok.headers.get("Set-Cookie")!.split(";")[0];
    const page = await exec(new Request("https://control.test/admin", { headers: { Cookie: cookie } }), env);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("ร้าน A");
  });

  it("ชื่อร้านถูก escape", async () => {
    await createShop(env.CONTROL_DB, { id: "xss", name: "<script>alert(1)</script>", plan: "basic", slipQuota: 1, storageBytes: 0, expiresAt: null });
    const ok = await exec(new Request("https://control.test/admin/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) }), env);
    const cookie = ok.headers.get("Set-Cookie")!.split(";")[0];
    const text = await (await exec(new Request("https://control.test/admin", { headers: { Cookie: cookie } }), env)).text();
    expect(text).not.toContain("<script>alert");
    expect(text).toContain("&lt;script&gt;");
  });

  it("POST จาก origin อื่น → 403", async () => {
    const r = await exec(new Request("https://control.test/admin", { method: "POST", headers: { Origin: "https://evil.test" }, body: new URLSearchParams({ id: "x" }) }), env);
    expect(r.status).toBe(403);
  });

  it("ลงทะเบียนร้านผ่าน API ด้วย ADMIN_API_TOKEN", async () => {
    const req = (token: string) =>
      new Request("https://control.test/api/admin/shops", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ id: "shop-b", name: "B", plan: "pro" }) });
    expect((await exec(req("wrong"), env)).status).toBe(401);
    const r = (await (await exec(req("admintok"), env)).json()) as { apiKey: string };
    expect(r.apiKey).toMatch(/^shp_shop-b_/);
    expect((await getShop(env.CONTROL_DB, "shop-b"))?.slip_quota_monthly).toBe(1500);
  });
});
