import { Form, Link, NavLink, Outlet } from "react-router";
import type { Route } from "./+types/layout";
import { requireCustomer } from "~/lib/auth.server";
import { customerUnreadCount } from "~/lib/tickets.server";
import { Avatar } from "~/components/ui";
import { Icon, type IconName } from "~/components/icons";
import { shopUI } from "~/lib/shop-ui";

export async function loader({ request }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  return { customer, unread: await customerUnreadCount(customer.id) };
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

const TABS: { to: string; label: string; icon: IconName; end?: boolean; badge?: boolean }[] = [
  { to: "/account", label: "สินค้าของฉัน", icon: "box", end: true },
  { to: "/account/tickets", label: "แจ้งปัญหา", icon: "chat", badge: true },
  { to: "/account/settings", label: "ตั้งค่าบัญชี", icon: "settings" },
];

function Badge({ n, className = "" }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span className={`flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold text-white ${className}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

function AccountLayout({ loaderData }: Route.ComponentProps) {
  const { customer, unread } = loaderData;
  return (
    <div className="mx-auto max-w-5xl md:grid md:grid-cols-[220px_minmax(0,1fr)] md:items-start md:gap-8">
      {/* คอม: เมนูด้านซ้าย */}
      <aside className="hidden md:sticky md:top-24 md:block">
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <Avatar name={customer.name} email={customer.email} url={customer.avatarUrl} className="h-11 w-11" />
            <div className="min-w-0">
              <div className="truncate font-bold">{customer.name || "บัญชีของฉัน"}</div>
              <div className="truncate text-xs text-slate-500">{customer.email}</div>
            </div>
          </div>
          <nav className="mt-4 space-y-1">
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${
                    isActive ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-600 hover:bg-slate-100"
                  }`
                }
              >
                <Icon name={t.icon} className="h-5 w-5" />
                <span className="flex-1">{t.label}</span>
                {t.badge && <Badge n={unread} />}
              </NavLink>
            ))}
          </nav>
          <div className="mt-3 space-y-1 border-t border-slate-100 pt-3">
            <Link to="/" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-600 hover:bg-slate-100">
              <Icon name="store" className="h-5 w-5" /> กลับไปหน้าร้าน
            </Link>
            <Form method="post" action="/logout">
              <button className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-rose-600 hover:bg-rose-50">
                <Icon name="logout" className="h-5 w-5" /> ออกจากระบบ
              </button>
            </Form>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        {/* มือถือ: โปรไฟล์ + แท็บแบ่ง 3 ช่องเท่ากัน กดง่าย */}
        <div className="md:hidden">
          <div className="mb-3 flex items-center gap-3">
            <Avatar name={customer.name} email={customer.email} url={customer.avatarUrl} className="h-11 w-11" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-bold">{customer.name || "บัญชีของฉัน"}</div>
              <div className="truncate text-xs text-slate-500">{customer.email}</div>
            </div>
          </div>
          <nav className="mb-5 grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/60 p-1">
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  `relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-xs transition ${
                    isActive ? "bg-white font-semibold text-brand-700 shadow-sm" : "text-slate-600"
                  }`
                }
              >
                <Icon name={t.icon} className="h-5 w-5" />
                {t.label}
                {t.badge && <Badge n={unread} className="absolute right-2 top-1" />}
              </NavLink>
            ))}
          </nav>
        </div>
        <Outlet />
      </div>
    </div>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/account-layout.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("account-layout", AccountLayout);
export type PageProps = Route.ComponentProps;
