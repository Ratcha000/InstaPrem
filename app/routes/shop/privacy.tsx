import type { Route } from "./+types/privacy";
import { getSettings } from "~/lib/settings.server";

export async function loader() {
  const s = await getSettings();
  return { shopName: s.shopName, contact: s.contactLine };
}

export function meta() {
  return [{ title: "นโยบายความเป็นส่วนตัว" }];
}

export default function Privacy({ loaderData }: Route.ComponentProps) {
  const { shopName, contact } = loaderData;
  return (
    <article className="card mx-auto max-w-2xl space-y-3 p-6 leading-relaxed text-slate-700">
      <h1 className="text-xl font-bold text-slate-900">นโยบายความเป็นส่วนตัว — {shopName}</h1>
      <p><b>ข้อมูลที่เก็บ:</b> อีเมล, รายการสั่งซื้อ, รูปสลิปการโอนเงิน และหมายเลข IP ขณะสั่งซื้อ</p>
      <p><b>วัตถุประสงค์:</b> เพื่อส่งมอบสินค้า ยืนยันการชำระเงิน ให้คุณตรวจสอบประวัติคำสั่งซื้อ และป้องกันการทุจริต</p>
      <p><b>การเปิดเผย:</b> รูปสลิปจะถูกส่งให้ผู้ให้บริการตรวจสอบสลิปเพื่อยืนยันการโอนเงินเท่านั้น เราไม่ขายหรือแบ่งปันข้อมูลของคุณให้บุคคลอื่น</p>
      <p><b>ระยะเวลาเก็บ:</b> เก็บตลอดระยะเวลาที่จำเป็นต่อการให้บริการและตามที่กฎหมายกำหนด</p>
      <p><b>สิทธิของคุณ:</b> คุณสามารถขอเข้าถึง แก้ไข หรือลบข้อมูลส่วนบุคคลได้ตาม พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล (PDPA){contact ? ` โดยติดต่อ ${contact}` : ""}</p>
    </article>
  );
}
