import { env } from "cloudflare:workers";

/** ค่าที่ส่งให้ฝั่ง browser ได้ (ไม่มีความลับ) */
export function publicConfig() {
  return { turnstileSiteKey: env.TURNSTILE_SECRET_KEY ? (env.TURNSTILE_SITE_KEY ?? "") : "" };
}
