/**
 * ตรวจว่า error มาจาก UNIQUE constraint ของ SQLite/D1 หรือไม่
 * Drizzle ห่อ error ของ D1 ไว้ใน DrizzleQueryError → ข้อความจริงอยู่ใน `cause` (อาจซ้อนหลายชั้น)
 * จึงต้องไล่ดูทั้งสาย ไม่ใช่แค่ String(e)
 */
export function isUniqueError(e: unknown): boolean {
  const seen = new Set<unknown>();
  let cur: unknown = e;
  while (cur != null && !seen.has(cur) && seen.size < 10) {
    seen.add(cur);
    const msg = cur instanceof Error ? cur.message : String(cur);
    if (/UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(msg)) return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}
