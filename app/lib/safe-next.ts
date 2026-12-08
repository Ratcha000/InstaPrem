/** ปลายทางหลัง login ต้องเป็น path ภายในเว็บเท่านั้น (กัน open redirect) */
export function safeNext(next: unknown, fallback = "/account"): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  // ลิงก์ที่หลุด URL ข้อมูลเบื้องหลังมา (/account.data?_routes=…) → แปลงกลับเป็นหน้าจริง ไม่งั้นเบราว์เซอร์จะดาวน์โหลดไฟล์ .data
  if (/\.data(?:[?#]|$)/.test(next) || /[?&]_routes=/.test(next)) {
    const u = new URL(next, "http://local");
    return pagePath(u.pathname, u.search);
  }
  return next;
}

/**
 * ตัดส่วนที่ React Router ใช้โหลดข้อมูลเบื้องหลังออก ให้เหลือ URL ของหน้าจริง
 *   /account.data?_routes=…  → /account
 *   /_root.data              → /
 */
export function pagePath(pathname: string, search = ""): string {
  let path = pathname;
  if (path.endsWith(".data")) {
    path = path.slice(0, -".data".length);
    if (path === "/_root") path = "/";
  }
  const sp = new URLSearchParams(search);
  sp.delete("_routes");
  const qs = sp.toString();
  return (path || "/") + (qs ? `?${qs}` : "");
}

/**
 * หน้าที่ผู้ใช้กำลังจะเปิด (ใช้เป็น ?next= ตอนพาไปหน้า login)
 * ตอนเปลี่ยนหน้าแบบไม่รีโหลด loader ได้ request.url เป็น /xxx.data?_routes=… ไม่ใช่ URL ของหน้า
 */
export function returnTo(request: Request): string {
  const url = new URL(request.url);
  return pagePath(url.pathname, url.search);
}
