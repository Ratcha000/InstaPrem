import type { Credential } from "./orders.server";

/** "2026-12-31" หรือ "31/12/2026" (ค.ศ./พ.ศ.) → เวลาสิ้นวันตามเวลาไทย (ms) */
export function parseDate(input: string): number | null {
  const s = input.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return null;
  if (y > 2400) y -= 543; // พ.ศ.
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  // วันที่ต้องมีจริงในเดือนนั้น — 31/02 หรือ 29/02 ในปีที่ไม่ใช่อธิกสุรทิน ต้องไม่ถูกเลื่อนไปเดือนถัดไปแบบเงียบ ๆ
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return Date.UTC(y, m - 1, d, 23, 59, 59) - 7 * 3600_000;
}

export type ParsedStock = { credential: Credential; expiresAt: number | null };

/**
 * แต่ละบรรทัด: อีเมล | รหัสผ่าน | จอ/โปรไฟล์ | PIN | วันหมดอายุ | หมายเหตุ
 * คั่นด้วย | หรือ tab หรือ , (คอลัมน์ท้ายๆ เว้นได้)
 */
export function parseStockLines(
  text: string,
  defaults: { profile?: string; expiresAt?: number | null },
  now = Date.now(),
): { items: ParsedStock[]; errors: string[] } {
  const items: ParsedStock[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const sep = line.includes("|") ? "|" : line.includes("\t") ? "\t" : ",";
    const [email = "", password = "", profile = "", pin = "", exp = "", ...note] = line.split(sep).map((x) => x.trim());
    if (!email) return errors.push(`บรรทัด ${idx + 1}: ไม่มีอีเมล/ชื่อผู้ใช้`);
    let expiresAt = defaults.expiresAt ?? null;
    if (exp) {
      const d = parseDate(exp);
      if (d == null) return errors.push(`บรรทัด ${idx + 1}: วันหมดอายุ "${exp}" ไม่ถูกต้อง (ไม่มีวันนี้ในปฏิทิน หรือรูปแบบผิด)`);
      expiresAt = d;
    }
    // สต็อกที่หมดอายุแล้วขายไม่ได้ตลอดไป → ไม่รับเข้า กันพิมพ์ปีผิด (เช่น 2025 แทน 2026)
    if (expiresAt != null && expiresAt < now) {
      return errors.push(`บรรทัด ${idx + 1}: วันหมดอายุ${exp ? ` "${exp}"` : "เริ่มต้น"} ผ่านมาแล้ว`);
    }
    const credential: Credential = { email };
    if (password) credential.password = password;
    if (profile || defaults.profile) credential.profile = profile || defaults.profile;
    if (pin) credential.pin = pin;
    if (note.length) credential.note = note.join(sep === "," ? ", " : " ");
    items.push({ credential, expiresAt });
  });
  return { items, errors };
}

export function maskLabel(c: Credential): string {
  const e = c.email ?? "";
  const [user, domain] = e.split("@");
  const masked = domain ? `${user.slice(0, 2)}***@${domain}` : `${e.slice(0, 3)}***`;
  return c.profile ? `${masked} · ${c.profile}` : masked;
}
