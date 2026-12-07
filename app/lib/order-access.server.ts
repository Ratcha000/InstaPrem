import { data } from "react-router";
import { requireCustomer } from "./auth.server";
import { linkOrdersByEmail } from "./customer.server";
import { getOrderByToken } from "./orders.server";

/**
 * เปิดหน้าออเดอร์ได้เฉพาะเจ้าของที่ login อยู่ — ลิงก์ออเดอร์หลุดไปถึงคนอื่นก็ดูรหัสไม่ได้
 * - ยังไม่ login → ไปหน้า login แล้วกลับมาหน้าเดิม
 * - login เป็นคนอื่น → 404 (ไม่บอกว่ามีออเดอร์นี้อยู่)
 * - ออเดอร์เก่าก่อนมีระบบสมาชิก (ยังไม่ผูกบัญชี) → ผูกให้เมื่อ login ด้วย Google อีเมลเดียวกัน
 *   (Google ยืนยันความเป็นเจ้าของอีเมลแล้ว) ไม่งั้นคืน `legacy` ให้หน้าเว็บบอกวิธีเปิด
 */
export async function requireOrderOwner(request: Request, token: string) {
  const customer = await requireCustomer(request);
  const found = await getOrderByToken(token);
  if (!found) throw data("ไม่พบคำสั่งซื้อ", { status: 404 });
  const { order } = found;

  if (order.customerId === customer.id) return { ...found, customer, legacy: false as const };
  if (order.customerId == null) {
    if (customer.googleLinked && order.email === customer.email) {
      await linkOrdersByEmail(customer.id, customer.email);
      return { ...found, order: { ...order, customerId: customer.id }, customer, legacy: false as const };
    }
    return { ...found, customer, legacy: true as const };
  }
  throw data("ไม่พบคำสั่งซื้อ", { status: 404 });
}

/** a***@gmail.com — บอกใบ้อีเมลที่ใช้สั่ง โดยไม่เปิดเผยทั้งหมด */
export function maskEmail(email: string) {
  const [user, domain] = email.split("@");
  return domain ? `${user.slice(0, 2)}***@${domain}` : "***";
}
