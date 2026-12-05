/**
 * สร้าง payload QR พร้อมเพย์ (EMVCo) พร้อมระบุยอดเงิน
 * target: เบอร์มือถือ 10 หลัก, เลขบัตรประชาชน/เลขผู้เสียภาษี 13 หลัก หรือ e-wallet 15 หลัก
 */
function tlv(id: string, value: string) {
  return id + String(value.length).padStart(2, "0") + value;
}

export function crc16(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function promptPayPayload(target: string, amountSatang?: number): string {
  const id = target.replace(/\D/g, "");
  let account: string;
  if (id.length >= 15) account = tlv("03", id);
  else if (id.length >= 13) account = tlv("02", id);
  else account = tlv("01", ("0000000000000" + "66" + id.replace(/^0/, "")).slice(-13));

  const parts = [
    tlv("00", "01"),
    tlv("01", amountSatang ? "12" : "11"),
    tlv("29", tlv("00", "A000000677010111") + account),
    tlv("53", "764"),
    amountSatang ? tlv("54", (amountSatang / 100).toFixed(2)) : "",
    tlv("58", "TH"),
  ].join("");
  const withCrcTag = parts + "6304";
  return withCrcTag + crc16(withCrcTag);
}
