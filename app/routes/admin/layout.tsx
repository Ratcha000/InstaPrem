import { useState } from "react";
import { Form, Link, NavLink, Outlet } from "react-router";
import type { Route } from "./+types/layout";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireAdmin } from "~/lib/auth.server";
import { can, type Permission } from "~/lib/permissions";
import { adminPendingCount } from "~/lib/tickets.server";
import { Icon, type IconName } from "~/components/icons";

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request);
  const [reviewing, tickets] = await Promise.all([
    can(admin, "orders:view") ? getDb().$count(schema.orders, eq(schema.orders.status, "reviewing")) : 0,
    can(admin, "tickets:view") ? adminPendingCount() : 0,
  ]);
  const allowed = MENU.filter((m) => !m.perm || can(admin, m.perm)).map((m) => m.to);
  return { admin, counts: { orders: reviewing, tickets }, allowed };
}

export function headers() {
  return { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
}

type MenuItem = { to: string; label: string; icon: IconName; end?: boolean; mobile?: boolean; badge?: "orders" | "tickets"; perm?: Permission | "master" };
const MENU: MenuItem[] = [
  { to: "/admin", label: "แดชบอร์ด", icon: "chart", end: true, mobile: true },
  { to: "/admin/orders", label: "ออเดอร์", icon: "cart", mobile: true, badge: "orders", perm: "orders:view" },
  { to: "/admin/tickets", label: "แจ้งปัญหา", icon: "chat", mobile: true, badge: "tickets", perm: "tickets:view" },
  { to: "/admin/products", label: "สินค้า & สต็อก", icon: "box", mobile: true, perm: "products:view" },
  { to: "/admin/categories", label: "หมวดหมู่", icon: "folder", perm: "categories:view" },
  { to: "/admin/customers", label: "ลูกค้า", icon: "user", perm: "customers:view" },
  { to: "/admin/settings", label: "ตั้งค่าร้าน", icon: "settings", perm: "settings:view" },
  { to: "/admin/team", label: "ทีมงาน & สิทธิ์", icon: "users", perm: "master" },
  { to: "/admin/audit", label: "ประวัติการแก้ไข", icon: "history", perm: "master" },
  { to: "/admin/security", label: "ความปลอดภัยบัญชี", icon: "shield" },
];

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const { admin, counts, allowed } = loaderData;
  const [more, setMore] = useState(false);
  const menu = MENU.filter((m) => allowed.includes(m.to));

  const item = (m: MenuItem, cls: string) => (
    <NavLink key={m.to} to={m.to} end={m.end} onClick={() => setMore(false)} className={({ isActive }) => `${cls} ${isActive ? "bg-brand-50 text-brand-700 font-semibold" : "text-slate-600 hover:bg-slate-100"}`}>
      <Icon name={m.icon} />
      <span className="flex-1">{m.label}</span>
      {m.badge && counts[m.badge] > 0 && <span className="badge bg-rose-500 text-white">{counts[m.badge]}</span>}
    </NavLink>
  );

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[240px_1fr]">
      <aside className="hidden border-r border-slate-200 bg-white md:flex md:flex-col">
        <Link to="/admin" className="px-5 py-5 text-lg font-bold text-brand-700">หลังบ้าน</Link>
        <nav className="flex flex-1 flex-col gap-1 px-3">{menu.map((m) => item(m, "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm"))}</nav>
        <div className="border-t border-slate-200 p-4 text-sm">
          <div className="truncate font-medium">{admin.email}</div>
          <div className="text-xs text-slate-500">{admin.role === "master" ? "Master" : "Admin"}</div>
          <div className="mt-3 flex gap-2">
            <Link to="/" target="_blank" className="btn-outline min-h-9 flex-1 text-xs">ดูหน้าร้าน</Link>
            <Form method="post" action="/admin/logout" className="flex-1">
              <button className="btn-ghost min-h-9 w-full text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700">ออกจากระบบ</button>
            </Form>
          </div>
        </div>
      </aside>

      <div className="pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        <header className="sticky top-0 z-20 flex h-14 items-center border-b border-slate-200 bg-white/90 px-4 backdrop-blur md:hidden">
          <span className="font-bold text-brand-700">หลังบ้าน</span>
        </header>
        <main className="mx-auto max-w-6xl p-4 md:p-8">
          <Outlet />
        </main>
      </div>

      {/* มือถือ: bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex [&>*]:flex-1 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {menu.filter((m) => m.mobile).map((m) => (
          <NavLink key={m.to} to={m.to} end={m.end} className={({ isActive }) => `relative flex h-16 flex-col items-center justify-center text-[11px] ${isActive ? "text-brand-700" : "text-slate-500"}`}>
            <Icon name={m.icon} className="h-6 w-6" />
            {m.label.split(" ")[0]}
            {m.badge && counts[m.badge] > 0 && <span className="badge absolute right-[20%] top-2 bg-rose-500 text-white">{counts[m.badge]}</span>}
          </NavLink>
        ))}
        <button onClick={() => setMore(!more)} className="flex h-16 flex-col items-center justify-center text-[11px] text-slate-500">
          <Icon name="menu" className="h-6 w-6" />เมนู
        </button>
      </nav>
      {more && (
        <div className="fixed inset-0 z-40 bg-black/30 md:hidden" onClick={() => setMore(false)}>
          <div className="absolute inset-x-0 bottom-0 space-y-1 rounded-t-3xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 px-3 text-sm text-slate-500">{admin.email}</div>
            {menu.map((m) => item(m, "flex items-center gap-3 rounded-xl px-3 py-3"))}
            <Link to="/" target="_blank" className="flex items-center gap-3 rounded-xl px-3 py-3 text-slate-600"><Icon name="store" /> ดูหน้าร้าน</Link>
            <Form method="post" action="/admin/logout">
              <button className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-rose-600"><Icon name="logout" /> ออกจากระบบ</button>
            </Form>
          </div>
        </div>
      )}
    </div>
  );
}
