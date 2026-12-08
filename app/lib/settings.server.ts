import { getDb, schema } from "~/db/client.server";
import { DEFAULT_COPY_ITEM, type CopyTemplate } from "./credential-text";

export type ShopSettings = {
  shopName: string;
  tagline: string;
  /** เบอร์/เลขบัตร/เลข e-wallet พร้อมเพย์ สำหรับสร้าง QR */
  promptpayId: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  /** ชื่อบัญชีผู้รับที่ใช้ตรวจกับสลิป (คั่นด้วยบรรทัดใหม่ได้หลายชื่อ) */
  receiverNames: string;
  orderTimeoutMinutes: number;
  lowStockThreshold: number;
  termsText: string;
  contactLine: string;
  /** ข้อความตอนลูกค้ากด "คัดลอกทั้งหมด": หัว / แต่ละชิ้น (ซ้ำทุกชิ้น) / ท้าย */
  copyHeader: string;
  copyItem: string;
  copyFooter: string;
};

export const DEFAULT_SETTINGS: ShopSettings = {
  shopName: "Premium Shop",
  tagline: "แอปพรีเมียมราคาประหยัด ได้รหัสทันทีหลังชำระเงิน",
  promptpayId: "",
  bankName: "",
  bankAccountNumber: "",
  bankAccountName: "",
  receiverNames: "",
  orderTimeoutMinutes: 15,
  lowStockThreshold: 3,
  termsText:
    "1. สินค้าเป็นบัญชีดิจิทัล ส่งมอบทันทีหลังชำระเงินสำเร็จ\n2. ห้ามเปลี่ยนรหัสผ่าน อีเมล หรือข้อมูลบัญชี\n3. ใช้งานได้ตามจำนวนจอที่ระบุเท่านั้น\n4. หากใช้งานไม่ได้ แจ้งร้านภายในระยะเวลารับประกันพร้อมเลขคำสั่งซื้อ\n5. ไม่รับคืนเงินหลังส่งมอบรหัสแล้ว ยกเว้นกรณีร้านไม่สามารถแก้ไขปัญหาได้",
  contactLine: "",
  copyHeader: "",
  copyItem: DEFAULT_COPY_ITEM,
  copyFooter: "",
};

export async function getSettings(): Promise<ShopSettings> {
  const rows = await getDb().select().from(schema.settings);
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    if (!(r.key in DEFAULT_SETTINGS)) continue;
    const def = DEFAULT_SETTINGS[r.key as keyof ShopSettings];
    out[r.key] = typeof def === "number" ? Number(r.value) || def : r.value;
  }
  return out as ShopSettings;
}

export async function saveSettings(values: Partial<ShopSettings>) {
  const db = getDb();
  const entries = Object.entries(values).filter(([k]) => k in DEFAULT_SETTINGS);
  if (!entries.length) return;
  await db.batch(
    entries.map(([key, value]) =>
      db
        .insert(schema.settings)
        .values({ key, value: String(value ?? "") })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: String(value ?? "") } }),
    ) as [any, ...any[]],
  );
}

export function copyTemplate(s: ShopSettings): CopyTemplate {
  return { header: s.copyHeader, item: s.copyItem, footer: s.copyFooter };
}
