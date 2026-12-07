import { Form, Link, NavLink, Outlet } from "react-router";
import type { Route } from "./+types/layout";
import { requireCustomer } from "~/lib/auth.server";
import { customerUnreadCount } from "~/lib/tickets.server";
import { Avatar } from "~/components/ui";

export async function loader({ request }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  return { customer, unread: await customerUnreadCount(customer.id) };
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

export default function AccountLayout({ loaderData }: Route.ComponentProps) {
  const { customer, unread } = loaderData;
  const tab = ({ isActive }: { isActive: boolean }) =>
    `relative shrink-0 rounded-full px-4 py-2 text-sm ${isActive ? "bg-brand-600 font-semibold text-white" : "text-slate-600 hover:bg-slate-100"}`;
  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700">
        <span aria-hidden>←</span> กลับหน้าหลัก
      </Link>
      <div className="mb-4 flex items-center gap-3">
        <Avatar name={customer.name} email={customer.email} url={customer.avatarUrl} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">{customer.name || "บัญชีของฉัน"}</div>
          <div className="truncate text-sm text-slate-500">{customer.email}</div>
        </div>
        <Form method="post" action="/logout">
          <button className="btn-ghost text-sm text-rose-600 hover:bg-rose-50 hover:text-rose-700">ออกจากระบบ</button>
        </Form>
      </div>
      <nav className="mb-5 flex gap-1 overflow-x-auto">
        <NavLink to="/account" end className={tab}>สินค้าของฉัน</NavLink>
        <NavLink to="/account/tickets" className={tab}>
          แจ้งปัญหา
          {unread > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold text-white">{unread}</span>}
        </NavLink>
        <NavLink to="/account/settings" className={tab}>ตั้งค่าบัญชี</NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
