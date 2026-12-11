/**
 * สัญญา (request/response) ระหว่างแอปร้านกับ Worker กลาง (control/)
 * ทุก endpoint ใต้ /api/* ยืนยันตัวด้วย header: Authorization: Bearer <SHOP_API_KEY>
 *
 *   POST /api/slip/verify      multipart: image=<ไฟล์สลิป>            → VerifyResponse
 *   GET  /api/shop/status                                              → ShopStatus
 *   POST /api/storage/report   JSON: StorageReport                     → { ok: true }
 */
import type { ProviderResult } from "./slip-providers";

export type ControlErrorCode = "unauthorized" | "suspended" | "expired" | "quota_exceeded" | "bad_request";

export type ControlError = { ok: false; error: ControlErrorCode; message: string };

export type VerifyResponse =
  | { ok: true; result: ProviderResult; usage: { used: number; limit: number } }
  | ControlError;

export type ShopStatus = {
  ok: true;
  shopId: string;
  name: string;
  plan: string;
  status: "active" | "suspended";
  /** ms epoch หรือ null = ไม่หมดอายุ */
  expiresAt: number | null;
  /** ยอดเช็คสลิปของเดือนนี้ (เวลาไทย) */
  slip: { month: string; used: number; limit: number };
  /** limitBytes = 0 หมายถึงไม่จำกัด */
  storage: { usedBytes: number; objectCount: number; limitBytes: number; reportedAt: number | null };
};

export type StorageReport = { bytes: number; objectCount: number };

export const CONTROL_ERROR_TEXT: Record<ControlErrorCode, string> = {
  unauthorized: "ร้านนี้ยังไม่ได้เชื่อมต่อกับระบบกลาง (SHOP_API_KEY ไม่ถูกต้อง)",
  suspended: "บริการของร้านถูกระงับชั่วคราว",
  expired: "แพ็กเกจของร้านหมดอายุ",
  quota_exceeded: "โควตาเช็คสลิปของเดือนนี้หมดแล้ว",
  bad_request: "คำขอไม่ถูกต้อง",
};

/** เดือนปัจจุบันตามเวลาไทย (YYYY-MM) — ใช้เป็นรอบนับโควตา */
export function thaiMonth(now = Date.now()): string {
  return new Date(now + 7 * 3600_000).toISOString().slice(0, 7);
}
