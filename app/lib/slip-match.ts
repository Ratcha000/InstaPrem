/**
 * ตรวจว่าบัญชีผู้รับบนสลิป (ซึ่งมักถูกปิดบางหลัก เช่น xxx-x-x5678-x)
 * ตรงกับบัญชีของร้านหรือไม่ — เทียบเฉพาะตำแหน่งที่เป็นตัวเลข
 */
export function maskedAccountMatches(masked: string, actual: string): boolean {
  const m = masked.replace(/[^0-9xX*]/g, "").toLowerCase().replace(/\*/g, "x");
  const a = actual.replace(/\D/g, "");
  const visible = m.replace(/x/g, "");
  if (visible.length < 3 || !a) return false;
  if (m.length === a.length) {
    for (let i = 0; i < m.length; i++) {
      if (m[i] !== "x" && m[i] !== a[i]) return false;
    }
    return true;
  }
  // ความยาวไม่เท่ากัน (เช่น พร้อมเพย์เบอร์มือถือมี 66 นำหน้า) → เทียบจากท้าย
  const mt = m.slice(-Math.min(m.length, a.length));
  const at = a.slice(-mt.length);
  for (let i = 0; i < mt.length; i++) {
    if (mt[i] !== "x" && mt[i] !== at[i]) return false;
  }
  return mt.replace(/x/g, "").length >= 3;
}

const TITLE_PREFIX =
  /^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|บริษัท|บจก\.|mr\.?|mrs\.?|ms\.?|miss)\s*/i;

export function normalizeName(name: string): string {
  return name
    .trim()
    .replace(TITLE_PREFIX, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** ชื่อบนสลิปมักถูกตัด เช่น "นาย สมชาย ใ" → ใช้การขึ้นต้นด้วยกัน */
export function nameMatches(slipName: string, expected: string): boolean {
  const s = normalizeName(slipName).replace(/[.\s]+$/, "");
  const e = normalizeName(expected);
  if (s.length < 2 || !e) return false;
  const sFirst = s.split(" ")[0];
  const eFirst = e.split(" ")[0];
  return e.startsWith(s) || s.startsWith(e) || (sFirst.length >= 2 && sFirst === eFirst);
}
