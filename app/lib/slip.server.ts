import { env } from "cloudflare:workers";
import type { ShopSettings } from "./settings.server";
import { maskedAccountMatches, nameMatches } from "./slip-match";

export type SlipCheck =
  /** ผ่านทุกเงื่อนไข → ส่งมอบสินค้าทันที */
  | { result: "passed"; transRef: string; amount: number; raw: string }
  /** สลิปผิดแน่นอน (ยอดไม่ตรง, ใช้ซ้ำ, ไม่ใช่สลิป) → ให้ลูกค้าอัปใหม่ */
  | { result: "failed"; reason: string; transRef?: string; amount?: number; raw: string }
  /** ตรวจอัตโนมัติไม่ได้ (API ล่ม/โควตาหมด/ข้อมูลไม่พอ) → ส่งให้ admin ตรวจเอง */
  | { result: "error"; reason: string; transRef?: string; amount?: number; raw: string };

type Party = {
  bank?: { id?: string; name?: string; short?: string };
  account?: {
    name?: { th?: string; en?: string };
    bank?: { type?: string; account?: string };
    proxy?: { type?: string; account?: string };
  };
};
type EasySlipResponse = {
  status: number;
  message?: string;
  data?: {
    transRef: string;
    date: string;
    amount: { amount: number };
    receiver?: Party;
    sender?: Party;
  };
};

const ERROR_TEXT: Record<string, string> = {
  invalid_image: "ไฟล์ไม่ใช่รูปภาพสลิปที่ถูกต้อง",
  image_size_too_large: "ไฟล์ใหญ่เกินไป (สูงสุด 4MB)",
  qrcode_not_found: "ไม่พบ QR code บนสลิป กรุณาอัปโหลดสลิปที่เห็น QR ชัดเจน",
  slip_not_found: "ไม่พบข้อมูลสลิปนี้ในระบบธนาคาร",
  duplicate_slip: "สลิปนี้ถูกใช้ไปแล้ว",
  slip_expired: "สลิปหมดอายุ",
};

type Expected = { amount: number; createdAt: number; settings: ShopSettings };
type RawSlip = { transRef: string; date: string; amount: { amount: number }; receiver?: Party };

export async function verifySlip(file: File, expected: Expected): Promise<SlipCheck> {
  switch (env.SLIP_PROVIDER) {
    case "mock":
      // โหมดทดสอบ: ถือว่าสลิปถูกต้องเสมอ (ห้ามใช้ใน production)
      return { result: "passed", transRef: `MOCK-${crypto.randomUUID()}`, amount: expected.amount, raw: JSON.stringify({ mock: true }) };
    case "easyslip":
      return verifyEasySlip(file, expected);
    case "thunder":
    default:
      return verifyThunder(file, expected);
  }
}

/* ------------------------- Thunder Solution (v2) ------------------------- */

type ThunderResponse = {
  success: boolean;
  message?: string;
  error?: { code: string; message: string };
  data?: { isDuplicate?: boolean; rawSlip?: RawSlip };
};

/** error ที่แน่ใจว่าสลิป/รูปผิด → ให้ลูกค้าอัปใหม่ (ที่เหลือส่งให้ admin ตรวจ) */
const THUNDER_BAD: Record<string, string> = {
  SLIP_NOT_FOUND: "ไม่พบข้อมูลสลิป หรือไม่พบ QR code บนรูป กรุณาอัปโหลดสลิปที่เห็น QR ชัดเจน",
  INVALID_IMAGE_FORMAT: "ไฟล์ไม่ใช่รูปภาพที่ถูกต้อง",
  IMAGE_SIZE_TOO_LARGE: "ไฟล์ใหญ่เกินไป (สูงสุด 4MB)",
  VALIDATION_ERROR: "รูปสลิปไม่ถูกต้อง",
};

async function verifyThunder(file: File, expected: Expected): Promise<SlipCheck> {
  if (!env.THUNDER_API_KEY) return { result: "error", reason: "ยังไม่ได้ตั้งค่า THUNDER_API_KEY", raw: "" };
  let res: Response;
  let body: ThunderResponse;
  try {
    const form = new FormData();
    form.append("image", file);
    form.append("checkDuplicate", "true");
    res = await fetch("https://api.thunder.in.th/v2/verify/bank", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.THUNDER_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    body = (await res.json()) as ThunderResponse;
  } catch (e) {
    return { result: "error", reason: `เชื่อมต่อระบบตรวจสลิปไม่ได้: ${String(e)}`, raw: "" };
  }
  const raw = JSON.stringify(body).slice(0, 4000);

  if (!body.success || !body.data?.rawSlip) {
    const code = body.error?.code ?? `HTTP_${res.status}`;
    if (THUNDER_BAD[code]) return { result: "failed", reason: THUNDER_BAD[code], raw };
    // SLIP_PENDING (สลิปกรุงเทพ < 5 นาที), QUOTA_EXCEEDED, INVALID_API_KEY, 5xx → ให้คนตรวจ
    return { result: "error", reason: `ตรวจอัตโนมัติไม่สำเร็จ (${code})`, raw };
  }
  const slip = body.data.rawSlip;
  // Thunder แจ้งสลิปซ้ำเป็น success + isDuplicate (ไม่ใช่ error)
  if (body.data.isDuplicate) {
    return { result: "failed", reason: "สลิปนี้ถูกใช้ไปแล้ว", transRef: slip.transRef, amount: Math.round(slip.amount.amount * 100), raw };
  }
  return checkSlip(slip, expected, raw);
}

/* ------------------------------ EasySlip (v1) ----------------------------- */

async function verifyEasySlip(file: File, expected: Expected): Promise<SlipCheck> {
  if (!env.EASYSLIP_API_KEY) return { result: "error", reason: "ยังไม่ได้ตั้งค่า EASYSLIP_API_KEY", raw: "" };
  let res: Response;
  let body: EasySlipResponse;
  try {
    const form = new FormData();
    form.append("file", file);
    form.append("checkDuplicate", "true");
    res = await fetch("https://api.easyslip.com/v1/verify", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.EASYSLIP_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    body = (await res.json()) as EasySlipResponse;
  } catch (e) {
    return { result: "error", reason: `เชื่อมต่อระบบตรวจสลิปไม่ได้: ${String(e)}`, raw: "" };
  }
  const raw = JSON.stringify(body).slice(0, 4000);

  if (body.status !== 200 || !body.data) {
    const code = body.message ?? `http_${res.status}`;
    const definitelyBad = ["invalid_image", "image_size_too_large", "qrcode_not_found", "duplicate_slip", "slip_expired"];
    if (definitelyBad.includes(code)) return { result: "failed", reason: ERROR_TEXT[code] ?? code, raw };
    return { result: "error", reason: `ตรวจอัตโนมัติไม่สำเร็จ (${code})`, raw };
  }
  return checkSlip(body.data, expected, raw);
}

/* ------------------- เงื่อนไขของร้าน (ใช้ร่วมทุกผู้ให้บริการ) ------------------- */

function checkSlip(d: RawSlip, expected: Expected, raw: string): SlipCheck {
  const amount = Math.round(d.amount.amount * 100);
  const base = { transRef: d.transRef, amount, raw };

  if (amount !== expected.amount) {
    return { result: "failed", reason: `ยอดเงินในสลิป (${(amount / 100).toFixed(2)}) ไม่ตรงกับยอดที่ต้องชำระ`, ...base };
  }
  const slipTime = Date.parse(d.date);
  // เผื่อเวลาคลาดเคลื่อน 2 นาที
  if (Number.isFinite(slipTime) && slipTime < expected.createdAt - 2 * 60_000) {
    return { result: "failed", reason: "สลิปนี้โอนก่อนสร้างคำสั่งซื้อ", ...base };
  }
  const recv = receiverCheck(d.receiver, expected.settings);
  if (recv === "mismatch") return { result: "failed", reason: "บัญชีผู้รับในสลิปไม่ใช่บัญชีของร้าน", ...base };
  if (recv === "unknown") return { result: "error", reason: "ยืนยันบัญชีผู้รับอัตโนมัติไม่ได้", ...base };
  return { result: "passed", ...base };
}

export function receiverCheck(receiver: Party | undefined, s: ShopSettings): "ok" | "mismatch" | "unknown" {
  const ourAccounts = [s.bankAccountNumber, s.promptpayId].filter(Boolean);
  const slipAccounts = [receiver?.account?.bank?.account, receiver?.account?.proxy?.account].filter(
    (x): x is string => !!x,
  );
  if (slipAccounts.length && ourAccounts.length) {
    const hit = slipAccounts.some((m) => ourAccounts.some((a) => maskedAccountMatches(m, a)));
    return hit ? "ok" : "mismatch";
  }
  // ไม่มีเลขบัญชีบนสลิป → ใช้ชื่อผู้รับ
  const ourNames = [s.bankAccountName, ...s.receiverNames.split("\n")].map((x) => x.trim()).filter(Boolean);
  const slipNames = [receiver?.account?.name?.th, receiver?.account?.name?.en].filter((x): x is string => !!x);
  if (slipNames.length && ourNames.length) {
    return slipNames.some((n) => ourNames.some((o) => nameMatches(n, o))) ? "ok" : "mismatch";
  }
  return "unknown";
}
