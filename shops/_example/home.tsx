/**
 * ตัวอย่างหน้าแรกเฉพาะร้าน — คัดลอกไปเป็น shops/<รหัสร้าน>/home.tsx
 * ใช้ข้อมูลชุดเดียวกับหน้าแรกปกติ (loaderData: featured, bestSellers, newest, counts)
 * ไม่มีไฟล์นี้ = ใช้หน้าแรกปกติ (app/routes/shop/home.tsx)
 * import คอมโพเนนต์ของแอปได้ด้วย ~/ เช่น ~/components/ui (ห้าม import ค่าจากไฟล์ใน ~/routes/ — ได้แค่ import type)
 */
import { Link } from "react-router";
import { ProductCard } from "~/components/ui";
import type { ShopUIProps } from "~/lib/shop-ui";
import type { PageProps } from "~/routes/shop/home";

export default function ExampleHome({ loaderData }: ShopUIProps<PageProps>) {
  const { featured, bestSellers } = loaderData;
  const products = featured.length ? featured : bestSellers;
  return (
    <div className="space-y-8">
      <section className="rounded-3xl bg-gradient-to-br from-brand-600 to-brand-900 px-6 py-12 text-center text-white">
        <h1 className="text-3xl font-bold md:text-4xl">ยินดีต้อนรับ</h1>
        <p className="mt-2 text-brand-100">ได้รหัสทันทีหลังชำระเงิน ตลอด 24 ชั่วโมง</p>
        <Link to="/products" className="btn mt-6 bg-white text-brand-700 hover:bg-brand-50">
          ดูสินค้าทั้งหมด
        </Link>
      </section>
      <section>
        <h2 className="mb-4 text-xl font-bold">สินค้าแนะนำ</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {products.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      </section>
    </div>
  );
}
