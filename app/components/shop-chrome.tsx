/**
 * โครงหน้าร้าน: header / footer / เมนูล่างบนมือถือ + ชิ้นส่วนที่ใช้ซ้ำได้
 * ร้านแทนได้ด้วย shops/<SHOP>/header.tsx, footer.tsx, mobile-nav.tsx — และ import ชิ้นส่วนจากไฟล์นี้ไปใช้ต่อได้
 */
import { Form, Link, NavLink, useLocation } from "react-router";
import shopLogo from "virtual:shop-logo";
import { Avatar } from "~/components/ui";
import { Icon } from "~/components/icons";
import { Ornament } from "~/components/xmas";
import { useCart } from "~/lib/cart";
import { shopUI } from "~/lib/shop-ui";

/** URL โลโก้ของร้าน (shops/<SHOP>/logo.*) หรือ null */
export { shopLogo };

/** ข้อมูลที่ header/footer ได้รับ (รวม header/footer เฉพาะร้าน) */
export type ShopChromeProps = {
  shopName: string;
  tagline: string;
  contactLine: string;
  categories: { name: string; slug: string; icon: string | null }[];
  customer: { name: string; email: string; avatarUrl: string | null } | null;
  unread: number;
  /** URL โลโก้ของร้าน (shops/<SHOP>/logo.*) หรือ null */
  logo: string | null;
};

/** โลโก้ร้าน: รูปจาก shops/<SHOP>/logo.* ถ้ามี ไม่งั้นเป็นตัวอักษรแรกของชื่อร้าน */
export function ShopLogo({ shopName, logo, className = "h-8 w-8" }: { shopName: string; logo: string | null; className?: string }) {
  if (logo) return <img src={logo} alt={shopName} className={`${className} shrink-0 rounded-xl object-contain`} />;
  return (
    <span className={`${className} flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-fuchsia-500 text-sm text-white shadow-md shadow-brand-600/30`}>
      {shopName.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** ช่องค้นหาสินค้า */
export function SearchBox({ className = "ml-auto flex-1 md:max-w-md" }: { className?: string }) {
  const location = useLocation();
  const q = location.pathname === "/products" ? new URLSearchParams(location.search).get("q") ?? "" : "";
  return (
    <Form action="/products" className={className}>
      <input
        key={q}
        name="q"
        defaultValue={q}
        type="search"
        placeholder="ค้นหา Netflix, Disney+…"
        className="input min-h-10 rounded-full bg-slate-100"
        aria-label="ค้นหาสินค้า"
      />
    </Form>
  );
}

/** กระดิ่ง: มีเรื่องแจ้งปัญหาที่ร้านตอบ/อัปเดตแล้วยังไม่ได้อ่าน */
export function Bell({ unread }: { unread: number }) {
  return (
    <Link to="/account/tickets" className="btn-ghost relative px-3" aria-label={unread ? `การแจ้งเตือน ${unread} รายการ` : "การแจ้งเตือน"}>
      <Icon name="megaphone" className="h-6 w-6" />
      {unread > 0 && (
        <span className="absolute right-1 top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold text-white">{unread}</span>
      )}
    </Link>
  );
}

export function CartIcon() {
  const items = useCart();
  const count = items.reduce((s, i) => s + i.qty, 0);
  return (
    <span className="relative inline-flex">
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8}>
        <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="10" cy="20" r="1.3" />
        <circle cx="17" cy="20" r="1.3" />
      </svg>
      {count > 0 && (
        <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold text-white">
          {count}
        </span>
      )}
    </span>
  );
}

const tabs = [
  { to: "/", label: "หน้าแรก", icon: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z", end: true },
  { to: "/products", label: "สินค้า", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  { to: "/cart", label: "ตะกร้า", cart: true },
  { to: "/account", label: "บัญชี", icon: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", account: true },
];

/** header ปกติ (แทนได้ด้วย shops/<SHOP>/header.tsx) */
export function DefaultHeader({ shopName, logo, customer, unread }: ShopChromeProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/60 bg-white/70 shadow-[0_1px_0_rgba(15,23,42,0.04)] backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:h-16">
        <Link to="/" className="flex shrink-0 items-center gap-2 text-lg font-bold tracking-tight">
          <ShopLogo shopName={shopName} logo={logo} />
          <span className="hidden bg-gradient-to-r from-brand-700 to-fuchsia-600 bg-clip-text text-transparent sm:inline">{shopName}</span>
        </Link>
        <SearchBox />
        {customer && <div className="md:hidden"><Bell unread={unread} /></div>}
        <nav className="hidden items-center gap-1 md:flex">
          <NavLink to="/products" className="btn-ghost">สินค้าทั้งหมด</NavLink>
          <Link to="/cart" className="btn-ghost" aria-label="ตะกร้า"><CartIcon /></Link>
          {customer ? (
            <>
              <Bell unread={unread} />
              <Link to="/account" className="btn-ghost max-w-48 px-2" title={customer.email}>
                <Avatar name={customer.name} email={customer.email} url={customer.avatarUrl} />
                <span className="truncate">{customer.name || "บัญชีของฉัน"}</span>
              </Link>
            </>
          ) : (
            <>
              <Link to="/login" className="btn-ghost">เข้าสู่ระบบ</Link>
              <Link to="/register" className="btn-primary min-h-10">สมัครสมาชิก</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

/** footer ปกติ (แทนได้ด้วย shops/<SHOP>/footer.tsx) */
export function DefaultFooter({ shopName, logo, contactLine }: ShopChromeProps) {
  return (
    <footer className="relative mt-16 border-t border-slate-200 bg-white">
      <Ornament name="dog" className="absolute -top-[42px] right-4 h-auto w-[72px] md:right-10 md:-top-[52px] md:w-[90px]" />
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-4 gap-y-6 px-4 py-7 text-sm md:grid-cols-[1.5fr_1fr_1fr] md:gap-8 md:py-10">
        <div className="col-span-2 flex items-center gap-2 md:col-span-1 md:items-start">
          {logo && <ShopLogo shopName={shopName} logo={logo} />}
          <div className="bg-gradient-to-r from-brand-700 to-fuchsia-600 bg-clip-text text-base font-bold text-transparent md:text-lg">{shopName}</div>
        </div>
        <div>
          <div className="font-semibold text-slate-900">ร้านค้า</div>
          <ul className="mt-2 space-y-1.5 text-slate-500 md:mt-3 md:space-y-2">
            <li><Link to="/products" className="hover:text-brand-700">สินค้าทั้งหมด</Link></li>
            <li><Link to="/cart" className="hover:text-brand-700">ตะกร้าสินค้า</Link></li>
            <li><Link to="/account" className="hover:text-brand-700">บัญชีของฉัน / ประวัติการซื้อ</Link></li>
          </ul>
        </div>
        <div>
          <div className="font-semibold text-slate-900">ช่วยเหลือ</div>
          <ul className="mt-2 space-y-1.5 text-slate-500 md:mt-3 md:space-y-2">
            <li><Link to="/terms" className="hover:text-brand-700">เงื่อนไขการใช้งาน</Link></li>
            <li><Link to="/privacy" className="hover:text-brand-700">นโยบายความเป็นส่วนตัว</Link></li>
            {contactLine && <li>ติดต่อ: {contactLine}</li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-100 py-4 text-center text-xs text-slate-400">
        © {new Date().getFullYear()} {shopName}
      </div>
    </footer>
  );
}

/** เมนูล่างบนมือถือแบบปกติ (แทนได้ด้วย shops/<SHOP>/mobile-nav.tsx) */
export function DefaultMobileNav({ customer, unread }: ShopChromeProps) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            `flex h-16 flex-col items-center justify-center gap-0.5 text-[11px] ${isActive ? "text-brand-700" : "text-slate-500"}`
          }
        >
          {t.cart ? (
            <CartIcon />
          ) : t.account && customer ? (
            <span className="relative">
              <Avatar name={customer.name} email={customer.email} url={customer.avatarUrl} className="h-6 w-6 text-[10px]" />
              {unread > 0 && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white" />}
            </span>
          ) : (
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round">
              <path d={t.icon} />
            </svg>
          )}
          {t.account && !customer ? "เข้าสู่ระบบ" : t.label}
        </NavLink>
      ))}
    </nav>
  );
}

export const Header = shopUI("header", DefaultHeader);
export const Footer = shopUI("footer", DefaultFooter);
export const MobileNav = shopUI("mobile-nav", DefaultMobileNav);
