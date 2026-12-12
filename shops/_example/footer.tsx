/**
 * ตัวอย่าง footer เฉพาะร้าน — คัดลอกไปเป็น shops/<รหัสร้าน>/footer.tsx
 * ไม่มีไฟล์นี้ = ใช้ footer ปกติ
 * contactLine มาจากหน้า "ตั้งค่าร้าน" ในหลังบ้าน (แม่ค้าแก้เองได้)
 */
import { Link } from "react-router";
import { ShopLogo, type ShopChromeProps } from "~/components/shop-chrome";
import type { ShopUIProps } from "~/lib/shop-ui";

export default function ExampleFooter({ shopName, logo, tagline, contactLine }: ShopUIProps<ShopChromeProps>) {
  return (
    <footer className="mt-16 bg-brand-900 text-brand-100">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 px-4 py-10 text-center text-sm">
        <ShopLogo shopName={shopName} logo={logo} className="h-12 w-12" />
        <div className="text-lg font-bold text-white">{shopName}</div>
        <p className="max-w-md">{tagline}</p>
        {contactLine && <p>ติดต่อ: {contactLine}</p>}
        <div className="flex gap-4 text-xs">
          <Link to="/terms" className="hover:text-white">เงื่อนไขการใช้งาน</Link>
          <Link to="/privacy" className="hover:text-white">นโยบายความเป็นส่วนตัว</Link>
        </div>
      </div>
      <div className="border-t border-white/10 py-4 text-center text-xs text-brand-200">© {new Date().getFullYear()} {shopName}</div>
    </footer>
  );
}
