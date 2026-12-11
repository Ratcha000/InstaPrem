import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { DEFAULT_SETTINGS } from "./settings.server";
import { verifySlip } from "./slip.server";

const settings = { ...DEFAULT_SETTINGS, bankAccountNumber: "123-4-56789-0", promptpayId: "0812345678", bankAccountName: "นาย ทดสอบ ร้านค้า" };
const createdAt = Date.parse("2026-12-05T10:00:00+07:00");
const expected = { amount: 9900, createdAt, settings };
const file = new File([new Uint8Array([1, 2, 3])], "slip.png", { type: "image/png" });

function thunderOk(over: Record<string, unknown> = {}, isDuplicate = false) {
  return {
    success: true,
    message: "Bank slip verified successfully",
    data: {
      isDuplicate,
      rawSlip: {
        transRef: "68370160657749I376388B35",
        date: "2026-12-05T10:03:00+07:00",
        amount: { amount: 99 },
        receiver: { bank: { short: "KBANK" }, account: { name: { th: "นาย ทดสอบ ร" }, bank: { type: "BANKAC", account: "xxx-x-x6789-x" } } },
        ...over,
      },
    },
  };
}

let lastRequest: { url: string; init: RequestInit } | null = null;
function mockFetch(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    lastRequest = { url, init };
    return new Response(JSON.stringify(body), { status });
  }));
}

beforeEach(() => {
  env.SLIP_PROVIDER = "thunder";
  env.THUNDER_API_KEY = "test-key";
});
afterEach(() => vi.unstubAllGlobals());

describe("Thunder v2", () => {
  it("passes a valid slip and sends the right request", async () => {
    mockFetch(200, thunderOk());
    const r = await verifySlip(file, expected);
    expect(r.result).toBe("passed");
    expect(r.result === "passed" && r.transRef).toBe("68370160657749I376388B35");
    expect(lastRequest!.url).toBe("https://api.thunder.in.th/v2/verify/bank");
    expect((lastRequest!.init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const form = lastRequest!.init.body as FormData;
    expect(form.get("image")).toBeInstanceOf(File);
    expect(form.get("checkDuplicate")).toBe("true");
  });
  it("rejects duplicates reported as success + isDuplicate", async () => {
    mockFetch(200, thunderOk({}, true));
    const r = await verifySlip(file, expected);
    expect(r).toMatchObject({ result: "failed", reason: "สลิปนี้ถูกใช้ไปแล้ว" });
  });
  it("rejects wrong amount", async () => {
    mockFetch(200, thunderOk({ amount: { amount: 9 } }));
    expect((await verifySlip(file, expected)).result).toBe("failed");
  });
  it("rejects slip sent before the order", async () => {
    mockFetch(200, thunderOk({ date: "2026-12-05T09:00:00+07:00" }));
    expect(await verifySlip(file, expected)).toMatchObject({ result: "failed", reason: "สลิปนี้โอนก่อนสร้างคำสั่งซื้อ" });
  });
  it("rejects another receiver account", async () => {
    mockFetch(200, thunderOk({ receiver: { account: { name: { th: "นาย อื่น" }, bank: { type: "BANKAC", account: "xxx-x-x1111-x" } } } }));
    expect(await verifySlip(file, expected)).toMatchObject({ result: "failed", reason: "บัญชีผู้รับในสลิปไม่ใช่บัญชีของร้าน" });
  });
  it("matches promptpay proxy and falls back to name", async () => {
    mockFetch(200, thunderOk({ receiver: { account: { name: { th: "x" }, proxy: { type: "MSISDN", account: "xxx-xxx-5678" } } } }));
    expect((await verifySlip(file, expected)).result).toBe("passed");
    mockFetch(200, thunderOk({ receiver: { account: { name: { th: "นาย ทดสอบ ร" } } } }));
    expect((await verifySlip(file, expected)).result).toBe("passed");
  });
  it("asks customer to re-upload on SLIP_NOT_FOUND", async () => {
    mockFetch(404, { success: false, error: { code: "SLIP_NOT_FOUND", message: "x" } });
    expect((await verifySlip(file, expected)).result).toBe("failed");
  });
  it("sends to admin review on SLIP_PENDING / quota / server error / network error", async () => {
    for (const [status, code] of [[404, "SLIP_PENDING"], [403, "QUOTA_EXCEEDED"], [500, "API_SERVER_ERROR"], [401, "INVALID_API_KEY"]] as const) {
      mockFetch(status, { success: false, error: { code, message: "x" } });
      expect(await verifySlip(file, expected)).toMatchObject({ result: "error", reason: `ตรวจอัตโนมัติไม่สำเร็จ (${code})` });
    }
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await verifySlip(file, expected)).result).toBe("error");
  });
  it("goes to review when key is missing", async () => {
    env.THUNDER_API_KEY = "";
    expect(await verifySlip(file, expected)).toMatchObject({ result: "error", reason: "ยังไม่ได้ตั้งค่า THUNDER_API_KEY" });
  });
});

/** secret ของร้านไม่อยู่ใน type Env ที่ generate จาก wrangler.jsonc */
const cenv = env as unknown as Record<string, string | undefined>;

describe("SLIP_PROVIDER=control (ตรวจผ่าน Worker กลาง)", () => {
  beforeEach(() => {
    cenv.SLIP_PROVIDER = "control";
    cenv.CONTROL_URL = "https://control.test";
    cenv.SHOP_API_KEY = "shp_shop-a_xxx";
  });
  afterEach(() => {
    delete cenv.CONTROL_URL;
    delete cenv.SHOP_API_KEY;
  });

  it("ส่งรูปไป /api/slip/verify พร้อม key ของร้าน แล้วตรวจเงื่อนไขร้านต่อ", async () => {
    mockFetch(200, { ok: true, result: { kind: "slip", slip: thunderOk().data.rawSlip, duplicate: false, raw: "{}" }, usage: { used: 1, limit: 10 } });
    const r = await verifySlip(file, expected);
    expect(r.result).toBe("passed");
    expect(lastRequest?.url).toBe("https://control.test/api/slip/verify");
    expect((lastRequest?.init.headers as Record<string, string>).Authorization).toBe("Bearer shp_shop-a_xxx");
  });

  it("ยอดไม่ตรง → failed (เงื่อนไขร้านยังตรวจที่ร้าน)", async () => {
    mockFetch(200, { ok: true, result: { kind: "slip", slip: { ...thunderOk().data.rawSlip, amount: { amount: 50 } }, duplicate: false, raw: "{}" }, usage: { used: 1, limit: 10 } });
    expect((await verifySlip(file, expected)).result).toBe("failed");
  });

  it("โควตาหมด (402) → error ให้แอดมินตรวจเอง", async () => {
    mockFetch(402, { ok: false, error: "quota_exceeded", message: "x" });
    const r = await verifySlip(file, expected);
    expect(r.result).toBe("error");
    expect(r.result === "error" && r.reason).toContain("โควตา");
  });

  it("ระบบกลางล่ม → error (ไม่ throw)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await verifySlip(file, expected)).result).toBe("error");
  });

  it("ยังไม่ตั้ง SHOP_API_KEY → error", async () => {
    delete cenv.SHOP_API_KEY;
    expect((await verifySlip(file, expected)).result).toBe("error");
  });
});
