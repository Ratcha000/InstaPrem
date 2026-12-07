/** ปลายทางหลัง login ต้องเป็น path ภายในเว็บเท่านั้น (กัน open redirect) */
export function safeNext(next: unknown, fallback = "/account"): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
