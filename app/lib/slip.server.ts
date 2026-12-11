import { env } from "cloudflare:workers";
import type { ShopSettings } from "./settings.server";
import { maskedAccountMatches, nameMatches } from "./slip-match";
import { verifyViaControl } from "./control.server";
import { callEasySlip, callThunder, type Party, type ProviderResult, type RawSlip } from "../../shared/slip-providers";

export type SlipCheck =
  /** ผ่านทุกเงื่อนไข → ส่งมอบสินค้าทันที */
  | { result: "passed"; transRef: string; amount: number; raw: string }
  /** สลิปผิดแน่นอน (ยอดไม่ตรง, ใช้ซ้ำ, ไม่ใช่สลิป) → ให้ลูกค้าอัปใหม่ */
  | { result: "failed"; reason: string; transRef?: string; amount?: number; raw: string }
  /** ตรวจอัตโนมัติไม่ได้ (API ล่ม/โควตาหมด/ข้อมูลไม่พอ) → ส่งให้ admin ตรวจเอง */
  | { result: "error"; reason: string; transRef?: string; amount?: number; raw: string };

type Expected = { amount: number; createdAt: number; settings: ShopSettings };

export async function verifySlip(file: File, expected: Expected): Promise<SlipCheck> {
  switch (env.SLIP_PROVIDER) {
    case "mock":
      // โหมดทดสอบ: ถือว่าสลิปถูกต้องเสมอ (ห้ามใช้ใน production)
      return { result: "passed", transRef: `MOCK-${crypto.randomUUID()}`, amount: expected.amount, raw: JSON.stringify({ mock: true }) };
    case "control":
      // ส่งให้ Worker กลางตรวจ (ร้านไม่ต้องถือ key ของผู้ให้บริการ — ดู control/)
      return fromProvider(await verifyViaControl(file), expected);
    case "easyslip":
      return fromProvider(await callEasySlip(file, env.EASYSLIP_API_KEY), expected);
    case "thunder":
    default:
      return fromProvider(await callThunder(file, env.THUNDER_API_KEY), expected);
  }
}

/** แปลงผลจากผู้ให้บริการ → ผลของร้าน (ตรวจยอด เวลา และบัญชีผู้รับ) */
function fromProvider(r: ProviderResult, expected: Expected): SlipCheck {
  switch (r.kind) {
    case "mock":
      return { result: "passed", transRef: `MOCK-${crypto.randomUUID()}`, amount: expected.amount, raw: r.raw };
    case "bad":
      return { result: "failed", reason: r.reason, raw: r.raw };
    case "error":
      return { result: "error", reason: r.reason, raw: r.raw };
    case "slip":
      if (r.duplicate) {
        return { result: "failed", reason: "สลิปนี้ถูกใช้ไปแล้ว", transRef: r.slip.transRef, amount: Math.round(r.slip.amount.amount * 100), raw: r.raw };
      }
      return checkSlip(r.slip, expected, r.raw);
  }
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
