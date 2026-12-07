import { env } from "cloudflare:workers";

/**
 * Fixed-window rate limit เก็บใน D1 (ทำงานเหมือนกันทั้งในเครื่องและบน Cloudflare)
 * คืน true ถ้ายังไม่เกินโควตา
 */
export async function rateLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - (now % (windowSec * 1000));
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN window_start = ?2 THEN count + 1 ELSE 1 END,
       window_start = ?2
     RETURNING count`,
  )
    .bind(key, windowStart)
    .first<{ count: number }>();
  return (row?.count ?? 0) <= limit;
}

export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "local";
}

/**
 * ดูอย่างเดียวว่า key นี้ใช้โควตาในช่วงเวลาปัจจุบันครบแล้วหรือยัง (ไม่นับเพิ่ม)
 * ใช้คู่กับ rateLimit() ที่เรียกเฉพาะตอนล้มเหลว → นับเฉพาะครั้งที่ผิด เช่น รหัสผ่านผิด
 */
export async function isLimited(key: string, limit: number, windowSec: number): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - (now % (windowSec * 1000));
  const row = await env.DB.prepare(`SELECT count FROM rate_limits WHERE key = ? AND window_start = ?`)
    .bind(key, windowStart)
    .first<{ count: number }>();
  return (row?.count ?? 0) >= limit;
}
