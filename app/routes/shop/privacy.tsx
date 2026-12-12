import type { Route } from "./+types/privacy";
import { getSettings } from "~/lib/settings.server";
import { shopUI } from "~/lib/shop-ui";

export async function loader() {
  const s = await getSettings();
  return { shopName: s.shopName, contact: s.contactLine };
}

export function meta() {
  return [{ title: "นโยบายความเป็นส่วนตัว" }];
}

function Privacy({ loaderData }: Route.ComponentProps) {
  const { shopName, contact } = loaderData;
  return (
    <article className="card mx-auto max-w-2xl space-y-3 p-6 leading-relaxed text-slate-700">
      <h1 className="text-xl font-bold text-slate-900">นโยบายความเป็นส่วนตัว — {shopName}</h1>
      <p><b>ข้อมูลที่เก็บ:</b> ข้อมูลบัญชีสมาชิก (ชื่อ, อีเมล, รหัสผ่านที่เข้ารหัสแบบทางเดียว), รายการสั่งซื้อ, รูปสลิปการโอนเงิน, ข้อความและรูปที่แนบในเรื่องแจ้งปัญหา และหมายเลข IP ขณะสั่งซื้อ</p>
      <p><b>เข้าสู่ระบบด้วย Google:</b> เราได้รับเฉพาะชื่อ อีเมล และรูปโปรไฟล์จาก Google เพื่อสร้างและยืนยันบัญชี เราไม่ได้รับรหัสผ่าน Google ของคุณ</p>
      <p><b>วัตถุประสงค์:</b> เพื่อส่งมอบสินค้า ยืนยันการชำระเงิน ให้คุณดูประวัติการซื้อ ติดตามและแก้ไขปัญหาสินค้า และป้องกันการทุจริต</p>
      <p><b>การเปิดเผย:</b> รูปสลิปจะถูกส่งให้ผู้ให้บริการตรวจสอบสลิปเพื่อยืนยันการโอนเงินเท่านั้น เราไม่ขายหรือแบ่งปันข้อมูลของคุณให้บุคคลอื่น</p>
      <p><b>ระยะเวลาเก็บ:</b> เก็บตลอดระยะเวลาที่จำเป็นต่อการให้บริการและตามที่กฎหมายกำหนด</p>
      <p><b>สิทธิของคุณ:</b> คุณสามารถขอเข้าถึง แก้ไข หรือลบข้อมูลส่วนบุคคลได้ตาม พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล (PDPA){contact ? ` โดยติดต่อ ${contact}` : ""}</p>
    </article>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/privacy.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("privacy", Privacy);
export type PageProps = Route.ComponentProps;
