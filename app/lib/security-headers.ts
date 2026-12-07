/**
 * Header ความปลอดภัยที่ใส่ให้ทุก response ใน workers/app.ts
 * - กันหน้าเว็บถูกฝังใน iframe ของเว็บอื่น (clickjacking): X-Frame-Options + CSP frame-ancestors
 * - CSP จำกัดแหล่งสคริปต์/รูป/ฟอร์ม ให้มาจากเว็บเราและบริการที่ใช้จริงเท่านั้น
 *   (ยังต้องเปิด 'unsafe-inline' ให้สคริปต์ เพราะ React Router ใส่ข้อมูลหน้าแบบ inline script)
 * - หลังบ้านทุกหน้าห้าม cache (มีข้อมูลลูกค้า/รหัส)
 * ใส่เฉพาะ header ที่ route ยังไม่ได้กำหนดเอง
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'",
  "frame-src https://challenges.cloudflare.com",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
].join("; ");

export function withSecurityHeaders(request: Request, response: Response, opts: { dev?: boolean } = {}): Response {
  // response บางตัว (เช่น จาก fetch) แก้ header ไม่ได้ → สร้างใหม่โดยคง body/status เดิม
  const res = new Response(response.body, response);
  const h = res.headers;
  const setDefault = (k: string, v: string) => {
    if (!h.has(k)) h.set(k, v);
  };

  setDefault("X-Content-Type-Options", "nosniff");
  setDefault("Referrer-Policy", "strict-origin-when-cross-origin");
  setDefault("X-Frame-Options", "DENY");

  if ((h.get("Content-Type") ?? "").includes("text/html")) {
    // ตอน dev (Vite) มี HMR/websocket และสคริปต์ที่ CSP เต็มจะบล็อก → ใส่แค่กันฝัง iframe
    setDefault("Content-Security-Policy", opts.dev ? "frame-ancestors 'none'" : CSP);
  }

  const path = new URL(request.url).pathname;
  if ((path === "/admin" || path.startsWith("/admin/")) && !/no-store/.test(h.get("Cache-Control") ?? "")) {
    h.set("Cache-Control", "private, no-store");
  }
  return res;
}
