/**
 * ตัวอย่าง header เฉพาะร้าน — คัดลอกไปเป็น shops/<รหัสร้าน>/header.tsx
 * ไม่มีไฟล์นี้ = ใช้ header ปกติ
 * ชิ้นส่วนที่ใช้ต่อได้ (~/components/shop-chrome): ShopLogo, SearchBox, CartIcon, Bell
 * อยากแค่เพิ่มของเหนือ header เดิม: return <><Banner /><Default {...props} /></>
 * เมนูล่างบนมือถือแยกเป็น mobile-nav.tsx
 */
import { Link, NavLink } from "react-router";
import { Bell, CartIcon, SearchBox, ShopLogo, type ShopChromeProps } from "~/components/shop-chrome";
import type { ShopUIProps } from "~/lib/shop-ui";

export default function ExampleHeader({ shopName, logo, categories, customer, unread }: ShopUIProps<ShopChromeProps>) {
  return (
    <header className="sticky top-0 z-30 bg-brand-900 text-white shadow-lg">
      {/* แถบประกาศ */}
      <div className="bg-brand-600 py-1 text-center text-xs">ส่งรหัสทันทีตลอด 24 ชม. · ติดต่อแอดมินได้ทุกวัน</div>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
        <Link to="/" className="flex shrink-0 items-center gap-2 text-lg font-bold">
          <ShopLogo shopName={shopName} logo={logo} className="h-9 w-9" />
          <span className="hidden sm:inline">{shopName}</span>
        </Link>
        <SearchBox className="ml-auto flex-1 text-slate-800 md:max-w-sm" />
        {customer && <div className="md:hidden"><Bell unread={unread} /></div>}
        <nav className="hidden items-center gap-4 text-sm md:flex">
          <Link to="/cart" aria-label="ตะกร้า"><CartIcon /></Link>
          {customer ? <Bell unread={unread} /> : <Link to="/login" className="rounded-full bg-white px-4 py-1.5 font-semibold text-brand-900">เข้าสู่ระบบ</Link>}
        </nav>
      </div>
      {/* เมนูหมวดหมู่ (จอใหญ่) */}
      {categories.length > 0 && (
        <nav className="hidden border-t border-white/10 md:block">
          <div className="mx-auto flex max-w-6xl gap-5 overflow-x-auto px-4 py-2 text-sm text-brand-100">
            <NavLink to="/products" end className="hover:text-white">ทั้งหมด</NavLink>
            {categories.map((c) => (
              <Link key={c.slug} to={`/products?cat=${encodeURIComponent(c.slug)}`} className="whitespace-nowrap hover:text-white">
                {c.name}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}
