import { formatDate } from "~/components/ui";

type Cred = { email?: string; password?: string; profile?: string; pin?: string; note?: string };

/** ข้อความรหัสบัญชีหลายชิ้นสำหรับคัดลอก (ใช้ทั้งหน้าออเดอร์และ "คัดลอก" ในสินค้าของฉัน) */
export function credentialText(
  items: { productName: string; categoryName?: string | null; orderCode?: string; expiresAt: number | null; credential: Cred }[],
): string {
  return items
    .map((d, i) =>
      [
        `#${i + 1} ${d.categoryName ? `[${d.categoryName}] ` : ""}${d.productName}${d.orderCode ? ` (ออเดอร์ ${d.orderCode})` : ""}`,
        d.credential.email && `อีเมล: ${d.credential.email}`,
        d.credential.password && `รหัสผ่าน: ${d.credential.password}`,
        d.credential.profile && `จอ/โปรไฟล์: ${d.credential.profile}`,
        d.credential.pin && `PIN: ${d.credential.pin}`,
        d.expiresAt && `หมดอายุ: ${formatDate(d.expiresAt)}`,
        d.credential.note && `หมายเหตุ: ${d.credential.note}`,
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}
