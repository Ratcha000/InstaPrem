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

/** ผลตรวจทีละแถว (ใช้แสดงตัวอย่างก่อนบันทึก และตรวจซ้ำฝั่ง server) */
export type StockRow = {
  line: number;
  credential: Credential | null;
  expiresAt: number | null;
  /** ผิดแน่ → บันทึกไม่ได้ */
  error?: string;
  /** น่าสงสัย → ต้องกดยืนยันก่อนบันทึก */
  warnings: string[];
};

const looksLikeFragment = (v: string) => parseDate(v) != null || /^\d{1,6}$/.test(v);

/**
 * แต่ละบรรทัด: อีเมล | รหัสผ่าน | จอ/โปรไฟล์ | PIN | วันหมดอายุ | หมายเหตุ
 * คั่นด้วย | หรือ tab หรือ , (คอลัมน์ท้ายๆ เว้นได้)
 */
export function analyzeStockLines(
  text: string,
  defaults: { profile?: string; expiresAt?: number | null },
  now = Date.now(),
): StockRow[] {
  const rows: StockRow[] = [];
  const seen = new Map<string, number>();
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const row: StockRow = { line: idx + 1, credential: null, expiresAt: null, warnings: [] };
    rows.push(row);
    const sep = line.includes("|") ? "|" : line.includes("\t") ? "\t" : ",";
    const [email = "", password = "", profile = "", pin = "", exp = "", ...note] = line.split(sep).map((x) => x.trim());
    if (!email) return void (row.error = "ไม่มีอีเมล/ชื่อผู้ใช้");
    let expiresAt = defaults.expiresAt ?? null;
    if (exp) {
      const d = parseDate(exp);
      if (d == null) return void (row.error = `วันหมดอายุ "${exp}" ไม่ถูกต้อง (ไม่มีวันนี้ในปฏิทิน หรือรูปแบบผิด)`);
      expiresAt = d;
    }
    // สต็อกที่หมดอายุแล้วขายไม่ได้ตลอดไป → ไม่รับเข้า กันพิมพ์ปีผิด (เช่น 2025 แทน 2026)
    if (expiresAt != null && expiresAt < now) {
      return void (row.error = `วันหมดอายุ${exp ? ` "${exp}"` : "เริ่มต้น"} ผ่านมาแล้ว`);
    }
    const credential: Credential = { email };
    if (password) credential.password = password;
    if (profile || defaults.profile) credential.profile = profile || defaults.profile;
    if (pin) credential.pin = pin;
    if (note.length) credential.note = note.join(sep === "," ? ", " : " ");
    row.credential = credential;
    row.expiresAt = expiresAt;

    // แถวที่กด Enter กลางแถว จะแตกเป็นเศษ เช่น "1234 | 2026-12-31" → อีเมลเป็นตัวเลข/วันที่
    if (looksLikeFragment(email) || (password && parseDate(password) != null)) {
      row.warnings.push("ข้อมูลอยู่ผิดช่อง — แถวนี้อาจถูกตัดขึ้นบรรทัดใหม่");
    } else if (!password) {
      row.warnings.push("ไม่มีรหัสผ่าน");
    }
    const key = `${email.toLowerCase()}|${credential.profile ?? ""}`;
    const dup = seen.get(key);
    if (dup) row.warnings.push(`ซ้ำกับบรรทัด ${dup}`);
    else seen.set(key, row.line);
  });
  return rows;
}

export function parseStockLines(
  text: string,
  defaults: { profile?: string; expiresAt?: number | null },
  now = Date.now(),
): { items: ParsedStock[]; errors: string[]; warnings: string[] } {
  const rows = analyzeStockLines(text, defaults, now);
  return {
    items: rows.flatMap((r) => (r.credential && !r.error ? [{ credential: r.credential, expiresAt: r.expiresAt }] : [])),
    errors: rows.flatMap((r) => (r.error ? [`บรรทัด ${r.line}: ${r.error}`] : [])),
    warnings: rows.flatMap((r) => (!r.error ? r.warnings.map((w) => `บรรทัด ${r.line}: ${w}`) : [])),
  };
}

export function maskLabel(c: Credential): string {
  const e = c.email ?? "";
  const [user, domain] = e.split("@");
  const masked = domain ? `${user.slice(0, 2)}***@${domain}` : `${e.slice(0, 3)}***`;
  return c.profile ? `${masked} · ${c.profile}` : masked;
}
