/**
 * ตัวอย่าง "ครอบหน้าเดิม" — คัดลอกไปเป็น shops/<รหัสร้าน>/product.tsx
 * ใช้หน้าสินค้าแบบปกติ (Default) แล้วเพิ่มกล่องรับประกันของร้านด้านล่าง
 * อยากเปลี่ยนทั้งหน้า: ไม่ต้อง render <Default /> แล้วเขียนเองจาก loaderData
 * (ปุ่ม/ฟอร์มที่ส่งข้อมูล ให้ดูชื่อช่องและ intent จากหน้าเดิมใน app/routes/shop/product.tsx)
 */
import type { ShopUIProps } from "~/lib/shop-ui";
import type { PageProps } from "~/routes/shop/product";

export default function ExampleProduct({ Default, ...props }: ShopUIProps<PageProps>) {
  return (
    <>
      <Default {...props} />
      <section className="mt-8 grid gap-3 rounded-2xl bg-brand-50 p-5 text-sm text-brand-900 md:grid-cols-3">
        <div>✅ รับประกันตลอดอายุการใช้งาน</div>
        <div>⚡ ส่งรหัสอัตโนมัติภายใน 1 นาที</div>
        <div>💬 มีปัญหาแจ้งได้ 24 ชม.</div>
      </section>
    </>
  );
}
