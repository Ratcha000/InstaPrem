/**
 * สลับหน้าตาเป็นของร้าน (shops/<SHOP>/<ชื่อ>.tsx) ถ้ามี — ไม่มี = ใช้แบบปกติ
 * เปลี่ยนได้แค่หน้าตา: loader/action (ราคา, เช็คสลิป, ส่งรหัส) ยังเป็นของกลางทุกร้าน
 *
 * ไฟล์ของร้านได้ props เดียวกับแบบปกติ + `Default` (แบบปกติ) — จะเขียนใหม่ทั้งหมด หรือครอบของเดิมก็ได้:
 *   export default function MyProduct({ Default, ...props }: ShopUIProps<PageProps>) {
 *     return <><Banner /><Default {...props} /></>;
 *   }
 */
import type { ComponentType } from "react";
import overrides from "virtual:shop-ui";
import type { ShopUIName } from "./shop-ui-names";

export type ShopUIProps<P> = P & { Default: ComponentType<P> };

/**
 * คืน type เดียวกับ Default (ไม่ให้ TypeScript ต้องคลี่ props ของ route — กัน type วนกลับ)
 * ดูไฟล์ของร้านตอน render ไม่ใช่ตอนโหลดโมดูล — ไฟล์ของร้าน import ชิ้นส่วนกลับมาที่แอปได้ (import วนกัน) โดยไม่พัง
 */
export function shopUI<C extends ComponentType<any>>(name: ShopUIName, Default: C): C {
  const Shop = (props: object) => {
    const Custom = overrides[name];
    return Custom ? <Custom {...props} Default={Default} /> : <Default {...(props as any)} />;
  };
  Shop.displayName = `ShopUI(${name})`;
  return Shop as unknown as C;
}
