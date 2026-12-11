/**
 * เรียกผู้ให้บริการตรวจสลิป (Thunder / EasySlip) แล้วแปลงผลให้เป็นรูปแบบกลาง
 * ใช้ได้ทั้งแอปร้าน (โหมดถือ key เอง) และ Worker กลาง (control/) — ห้าม import อะไรที่ผูกกับแอปใดแอปหนึ่ง
 * เงื่อนไขของร้าน (ยอดเงิน เวลา บัญชีผู้รับ) ไม่ได้ตรวจที่นี่ — อยู่ใน app/lib/slip.server.ts
 */

export type Party = {
  bank?: { id?: string; name?: string; short?: string };
  account?: {
    name?: { th?: string; en?: string };
    bank?: { type?: string; account?: string };
    proxy?: { type?: string; account?: string };
  };
};

export type RawSlip = { transRef: string; date: string; amount: { amount: number }; receiver?: Party; sender?: Party };

export type ProviderResult =
  /** อ่านสลิปได้ (duplicate = ผู้ให้บริการแจ้งว่าสลิปนี้เคยถูกตรวจแล้ว) */
  | { kind: "slip"; slip: RawSlip; duplicate: boolean; raw: string }
  /** สลิป/รูปผิดแน่นอน → ให้ลูกค้าอัปใหม่ */
  | { kind: "bad"; reason: string; raw: string }
  /**
   * ตรวจอัตโนมัติไม่ได้ → ส่งให้แอดมินตรวจเอง
   * billable = false เมื่อปัญหาอยู่ฝั่งระบบ (เชื่อมต่อไม่ได้, 5xx, key/โควตาของผู้ให้บริการ) — Worker กลางจะไม่นับโควตาร้าน
   */
  | { kind: "error"; reason: string; raw: string; billable: boolean }
  /** โหมดทดสอบ — ถือว่าผ่าน */
  | { kind: "mock"; raw: string };

export type SlipProvider = "thunder" | "easyslip" | "mock";

export async function callProvider(provider: SlipProvider, file: Blob, apiKey: string | undefined): Promise<ProviderResult> {
  switch (provider) {
    case "mock":
      return { kind: "mock", raw: JSON.stringify({ mock: true }) };
    case "easyslip":
      return callEasySlip(file, apiKey);
    case "thunder":
    default:
      return callThunder(file, apiKey);
  }
}

const TIMEOUT = 15_000;

/* ------------------------- Thunder Solution (v2) ------------------------- */

type ThunderResponse = {
  success: boolean;
  message?: string;
  error?: { code: string; message: string };
  data?: { isDuplicate?: boolean; rawSlip?: RawSlip };
};

/** error ที่แน่ใจว่าสลิป/รูปผิด → ให้ลูกค้าอัปใหม่ */
const THUNDER_BAD: Record<string, string> = {
  SLIP_NOT_FOUND: "ไม่พบข้อมูลสลิป หรือไม่พบ QR code บนรูป กรุณาอัปโหลดสลิปที่เห็น QR ชัดเจน",
  INVALID_IMAGE_FORMAT: "ไฟล์ไม่ใช่รูปภาพที่ถูกต้อง",
  IMAGE_SIZE_TOO_LARGE: "ไฟล์ใหญ่เกินไป (สูงสุด 4MB)",
  VALIDATION_ERROR: "รูปสลิปไม่ถูกต้อง",
};
/** error ที่เป็นปัญหาฝั่งเรา (ไม่ใช่ความผิดของร้าน) → ไม่นับโควตา */
const THUNDER_NOT_BILLABLE = new Set(["QUOTA_EXCEEDED", "INVALID_API_KEY", "UNAUTHORIZED", "FORBIDDEN", "RATE_LIMITED"]);

export async function callThunder(file: Blob, apiKey: string | undefined): Promise<ProviderResult> {
  if (!apiKey) return { kind: "error", reason: "ยังไม่ได้ตั้งค่า THUNDER_API_KEY", raw: "", billable: false };
  let res: Response;
  let body: ThunderResponse;
  try {
    const form = new FormData();
    form.append("image", file);
    form.append("checkDuplicate", "true");
    res = await fetch("https://api.thunder.in.th/v2/verify/bank", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT),
    });
    body = (await res.json()) as ThunderResponse;
  } catch (e) {
    return { kind: "error", reason: `เชื่อมต่อระบบตรวจสลิปไม่ได้: ${String(e)}`, raw: "", billable: false };
  }
  const raw = JSON.stringify(body).slice(0, 4000);

  if (!body.success || !body.data?.rawSlip) {
    const code = body.error?.code ?? `HTTP_${res.status}`;
    if (THUNDER_BAD[code]) return { kind: "bad", reason: THUNDER_BAD[code], raw };
    // SLIP_PENDING (สลิปกรุงเทพ < 5 นาที), QUOTA_EXCEEDED, INVALID_API_KEY, 5xx → ให้คนตรวจ
    const billable = res.status < 500 && !THUNDER_NOT_BILLABLE.has(code);
    return { kind: "error", reason: `ตรวจอัตโนมัติไม่สำเร็จ (${code})`, raw, billable };
  }
  // Thunder แจ้งสลิปซ้ำเป็น success + isDuplicate (ไม่ใช่ error)
  return { kind: "slip", slip: body.data.rawSlip, duplicate: !!body.data.isDuplicate, raw };
}

/* ------------------------------ EasySlip (v1) ----------------------------- */

type EasySlipResponse = { status: number; message?: string; data?: RawSlip };

const EASYSLIP_BAD: Record<string, string> = {
  invalid_image: "ไฟล์ไม่ใช่รูปภาพสลิปที่ถูกต้อง",
  image_size_too_large: "ไฟล์ใหญ่เกินไป (สูงสุด 4MB)",
  qrcode_not_found: "ไม่พบ QR code บนสลิป กรุณาอัปโหลดสลิปที่เห็น QR ชัดเจน",
  duplicate_slip: "สลิปนี้ถูกใช้ไปแล้ว",
  slip_expired: "สลิปหมดอายุ",
};
const EASYSLIP_NOT_BILLABLE = new Set(["unauthorized", "access_denied", "quota_exceeded", "account_not_verified", "application_expired", "application_deactivated"]);

export async function callEasySlip(file: Blob, apiKey: string | undefined): Promise<ProviderResult> {
  if (!apiKey) return { kind: "error", reason: "ยังไม่ได้ตั้งค่า EASYSLIP_API_KEY", raw: "", billable: false };
  let res: Response;
  let body: EasySlipResponse;
  try {
    const form = new FormData();
    form.append("file", file);
    form.append("checkDuplicate", "true");
    res = await fetch("https://api.easyslip.com/v1/verify", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT),
    });
    body = (await res.json()) as EasySlipResponse;
  } catch (e) {
    return { kind: "error", reason: `เชื่อมต่อระบบตรวจสลิปไม่ได้: ${String(e)}`, raw: "", billable: false };
  }
  const raw = JSON.stringify(body).slice(0, 4000);

  if (body.status !== 200 || !body.data) {
    const code = body.message ?? `http_${res.status}`;
    if (EASYSLIP_BAD[code]) return { kind: "bad", reason: EASYSLIP_BAD[code], raw };
    const billable = res.status < 500 && !EASYSLIP_NOT_BILLABLE.has(code);
    return { kind: "error", reason: `ตรวจอัตโนมัติไม่สำเร็จ (${code})`, raw, billable };
  }
  return { kind: "slip", slip: body.data, duplicate: false, raw };
}
