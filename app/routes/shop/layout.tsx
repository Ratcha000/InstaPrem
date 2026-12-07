import { Form, Link, NavLink, Outlet, useLocation } from "react-router";
import type { Route } from "./+types/layout";
import { activeCategories } from "~/lib/catalog.server";
import { getSettings } from "~/lib/settings.server";
import { useCart } from "~/lib/cart";

export async function loader() {
  const [settings, categories] = await Promise.all([getSettings(), activeCategories()]);
  return {
    shopName: settings.shopName,
    tagline: settings.tagline,
    contactLine: settings.contactLine,
    categories: categories.map((c) => ({ name: c.name, slug: c.slug, icon: c.icon })),
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    { title: loaderData?.shopName ?? "Shop" },
    { name: "description", content: loaderData?.tagline ?? "" },
  ];
}

function CartIcon() {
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
  { to: "/orders", label: "คำสั่งซื้อ", icon: "M7 3h10a2 2 0 0 1 2 2v16l-3-2-2 2-2-2-2 2-2-2-3 2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6" },
];

export default function ShopLayout({ loaderData }: Route.ComponentProps) {
  const { shopName, contactLine } = loaderData;
  const location = useLocation();
  const q = location.pathname === "/products" ? new URLSearchParams(location.search).get("q") ?? "" : "";

  return (
    <div className="flex min-h-dvh flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
      <header className="sticky top-0 z-30 border-b border-white/60 bg-white/70 shadow-[0_1px_0_rgba(15,23,42,0.04)] backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:h-16">
          <Link to="/" className="flex shrink-0 items-center gap-2 text-lg font-bold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-fuchsia-500 text-sm text-white shadow-md shadow-brand-600/30">
              {shopName.slice(0, 1).toUpperCase()}
            </span>
            <span className="hidden bg-gradient-to-r from-brand-700 to-fuchsia-600 bg-clip-text text-transparent sm:inline">{shopName}</span>
          </Link>
          <Form action="/products" className="ml-auto flex-1 md:max-w-md">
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
          <nav className="hidden items-center gap-1 md:flex">
            <NavLink to="/products" className="btn-ghost">สินค้าทั้งหมด</NavLink>
            <NavLink to="/orders" className="btn-ghost">ตรวจสอบคำสั่งซื้อ</NavLink>
            <Link to="/cart" className="btn-ghost" aria-label="ตะกร้า"><CartIcon /></Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-8">
        <Outlet />
      </main>

      <footer className="mt-16 border-t border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm md:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <div className="bg-gradient-to-r from-brand-700 to-fuchsia-600 bg-clip-text text-lg font-bold text-transparent">{shopName}</div>
            <p className="mt-2 max-w-xs text-slate-500">บัญชีแอปพรีเมียม ส่งรหัสอัตโนมัติหลังชำระเงิน ตรวจสลิปด้วยระบบ</p>
          </div>
          <div>
            <div className="font-semibold text-slate-900">ร้านค้า</div>
            <ul className="mt-3 space-y-2 text-slate-500">
              <li><Link to="/products" className="hover:text-brand-700">สินค้าทั้งหมด</Link></li>
              <li><Link to="/cart" className="hover:text-brand-700">ตะกร้าสินค้า</Link></li>
              <li><Link to="/orders" className="hover:text-brand-700">ตรวจสอบคำสั่งซื้อ</Link></li>
            </ul>
          </div>
          <div>
            <div className="font-semibold text-slate-900">ช่วยเหลือ</div>
            <ul className="mt-3 space-y-2 text-slate-500">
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
            ) : (
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round">
                <path d={t.icon} />
              </svg>
            )}
            {t.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
