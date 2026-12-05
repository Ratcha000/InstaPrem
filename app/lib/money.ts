/** เงินในระบบเก็บเป็นสตางค์ (integer) เสมอ */
export function formatBaht(satang: number): string {
  const baht = satang / 100;
  return (
    "฿" +
    baht.toLocaleString("th-TH", {
      minimumFractionDigits: Number.isInteger(baht) ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
}

/** "1,299.50" → 129950 · คืน null ถ้าไม่ใช่ตัวเลขที่ถูกต้อง */
export function parseBaht(input: string | null | undefined): number | null {
  if (input == null) return null;
  const s = String(input).replace(/[,\s฿]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function satangToBahtString(satang: number): string {
  return (satang / 100).toFixed(2);
}

/** สำหรับแกนกราฟ: 0 / 500 / 1.5K / 12K / 1.2M */
export function compactBaht(satang: number): string {
  const b = satang / 100;
  if (b >= 1_000_000) return `฿${+(b / 1_000_000).toFixed(1)}M`;
  if (b >= 10_000) return `฿${Math.round(b / 1000)}K`;
  if (b >= 1_000) return `฿${+(b / 1000).toFixed(1)}K`;
  return `฿${Math.round(b)}`;
}
