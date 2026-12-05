/** ใช้ได้ทั้ง server และ browser */
export const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

export function monthLabel(ym: string, withYear = true) {
  const [y, m] = ym.split("-").map(Number);
  return withYear ? `${TH_MONTH[m - 1]} ${String(y + 543).slice(-2)}` : TH_MONTH[m - 1];
}
