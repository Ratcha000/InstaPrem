import { formatDate } from "~/components/ui";

type Cred = { email?: string; password?: string; profile?: string; pin?: string; note?: string };

export type CopyItem = {
  productName: string;
  categoryName?: string | null;
  orderCode?: string;
  expiresAt: number | null;
  credential: Cred;
};

/** ข้อความที่ลูกค้าได้ตอนกด "คัดลอกทั้งหมด" — ร้านออกแบบเองได้ในหลังบ้าน (ตั้งค่าร้าน) */
export type CopyTemplate = { header: string; item: string; footer: string };

/** ข้อมูลทั้งออเดอร์ (ใช้ได้ทุกส่วน: หัว / แต่ละชิ้น / ท้าย) */
export type CopyContext = { customerName?: string; orderCode?: string; shopName?: string; contactLine?: string };

export const DEFAULT_COPY_ITEM = [
  "#{ลำดับ} {สินค้า}",
  "อีเมล: {อีเมล}",
  "รหัสผ่าน: {รหัสผ่าน}",
  "จอ/โปรไฟล์: {จอ}",
  "PIN: {PIN}",
  "หมดอายุ: {หมดอายุ}",
  "หมายเหตุ: {หมายเหตุ}",
].join("\n");

/** คำที่ใช้ใน {…} ได้ — [คำ, คำอธิบาย, ใช้ได้เฉพาะในส่วน "แต่ละชิ้น"] */
export const COPY_FIELDS: [string, string, boolean][] = [
  ["อีเมล", "อีเมล / ชื่อผู้ใช้", true],
  ["รหัสผ่าน", "รหัสผ่าน", true],
  ["จอ", "จอ / โปรไฟล์", true],
  ["PIN", "PIN", true],
  ["หมดอายุ", "วันหมดอายุ", true],
  ["หมายเหตุ", "หมายเหตุของรหัส", true],
  ["สินค้า", "ชื่อสินค้า", true],
  ["หมวด", "หมวด / แอป", true],
  ["ลำดับ", "ลำดับชิ้น 1, 2, 3…", true],
  ["ลูกค้า", "ชื่อลูกค้า", false],
  ["ออเดอร์", "เลขออเดอร์", false],
  ["จำนวน", "จำนวนชิ้นทั้งหมด", false],
  ["วันที่", "วันที่วันนี้", false],
  ["ร้าน", "ชื่อร้าน", false],
  ["ติดต่อ", "ช่องทางติดต่อร้าน", false],
];

const TAG = /\{([^{}\n]+)\}/g;

/**
 * แทน {คำ} ด้วยค่าจริง
 * บรรทัดที่ทุก {คำ} ว่าง (เช่น "PIN: {PIN}" แต่ชิ้นนี้ไม่มี PIN) จะถูกตัดทิ้งทั้งบรรทัด
 * {คำ} ที่ไม่รู้จักปล่อยไว้ตามเดิม
 */
export function fillTemplate(template: string, vars: Record<string, string | undefined>): string {
  return template
    .split(/\r?\n/)
    .flatMap((line) => {
      const tags = [...line.matchAll(TAG)].map((m) => m[1].trim()).filter((k) => k in vars);
      if (tags.length && tags.every((k) => !vars[k])) return [];
      return [line.replace(TAG, (all, k: string) => (k.trim() in vars ? (vars[k.trim()] ?? "") : all))];
    })
    .join("\n");
}

/** ข้อความรหัสบัญชีหลายชิ้นสำหรับคัดลอก (ใช้ทั้งหน้าออเดอร์และ "คัดลอก" ในสินค้าของฉัน) */
export function credentialText(items: CopyItem[], template?: Partial<CopyTemplate> | null, ctx: CopyContext = {}): string {
  const orders = [...new Set(items.map((i) => i.orderCode).filter(Boolean))];
  const global = {
    ลูกค้า: ctx.customerName,
    ออเดอร์: ctx.orderCode ?? orders.join(", "),
    จำนวน: String(items.length),
    วันที่: formatDate(Date.now()),
    ร้าน: ctx.shopName,
    ติดต่อ: ctx.contactLine,
  };
  const body = items
    .map((d, i) =>
      fillTemplate(template?.item?.trim() || DEFAULT_COPY_ITEM, {
        ...global,
        ออเดอร์: d.orderCode ?? global.ออเดอร์,
        ลำดับ: String(i + 1),
        สินค้า: d.productName,
        หมวด: d.categoryName ?? undefined,
        อีเมล: d.credential.email,
        รหัสผ่าน: d.credential.password,
        จอ: d.credential.profile,
        PIN: d.credential.pin,
        หมดอายุ: d.expiresAt ? formatDate(d.expiresAt) : undefined,
        หมายเหตุ: d.credential.note,
      }).trim(),
    )
    .join("\n\n");
  return [template?.header, body, template?.footer]
    .map((part, i) => (i === 1 ? part : part?.trim() ? fillTemplate(part, global).trim() : ""))
    .filter(Boolean)
    .join("\n\n");
}
