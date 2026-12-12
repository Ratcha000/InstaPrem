/**
 * ตัวอย่างการ์ดสินค้าเฉพาะร้าน — คัดลอกไปเป็น shops/<รหัสร้าน>/product-card.tsx
 * แก้ไฟล์เดียว เปลี่ยนการ์ดทั้งหน้าแรกและหน้ารายการสินค้า
 * ข้อมูลสินค้า (p): name, slug, image, price, compareAtPrice (สตางค์), stock, soldCount, durationDays, screenInfo
 */
import { Link } from "react-router";
import { Price, ProductImage, type ProductCardProps } from "~/components/ui";
import type { ShopUIProps } from "~/lib/shop-ui";

export default function ExampleProductCard({ p }: ShopUIProps<ProductCardProps>) {
  const out = p.stock <= 0;
  return (
    <Link to={`/p/${p.slug}`} prefetch="intent" className={`group block ${out ? "opacity-50" : ""}`}>
      <div className="relative overflow-hidden rounded-3xl bg-brand-50 p-3">
        <ProductImage src={p.image} name={p.name} className="aspect-square w-full rounded-2xl transition group-hover:scale-[1.03]" />
        <span className="absolute bottom-5 right-5 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-brand-700 shadow">
          {out ? "หมดชั่วคราว" : `พร้อมส่ง ${p.stock}`}
        </span>
      </div>
      <h3 className="mt-2 line-clamp-1 px-1 text-sm font-semibold">{p.name}</h3>
      <div className="px-1">
        <Price price={p.price} compareAt={p.compareAtPrice} />
      </div>
    </Link>
  );
}
