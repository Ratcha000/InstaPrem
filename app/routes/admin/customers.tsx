import { Form, Link, useSearchParams, useSubmit } from "react-router";
import type { Route } from "./+types/customers";
import { desc, like, or, sql } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireAdmin } from "~/lib/auth.server";
import { Avatar, formatDate } from "~/components/ui";

const PAGE = 30;

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request, "customers:view");
  const sp = new URL(request.url).searchParams;
  const q = sp.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const rows = await getDb()
    .select({
      id: schema.customers.id,
      email: schema.customers.email,
      name: schema.customers.name,
      avatarUrl: schema.customers.avatarUrl,
      isActive: schema.customers.isActive,
      verified: sql<number>`${schema.customers.emailVerifiedAt} IS NOT NULL`,
      google: sql<number>`${schema.customers.googleSub} IS NOT NULL`,
      lastLoginAt: schema.customers.lastLoginAt,
      createdAt: schema.customers.createdAt,
      paidOrders: sql<number>`(SELECT COUNT(*) FROM orders o WHERE o.customer_id = ${schema.customers.id} AND o.status = 'paid')`,
    })
    .from(schema.customers)
    .where(q ? or(like(schema.customers.email, `%${q.toLowerCase()}%`), like(schema.customers.name, `%${q}%`)) : undefined)
    .orderBy(desc(schema.customers.id))
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  return { customers: rows.slice(0, PAGE), hasMore: rows.length > PAGE, page };
}

export default function AdminCustomers({ loaderData }: Route.ComponentProps) {
  const { customers, hasMore, page } = loaderData;
  const [sp] = useSearchParams();
  const submit = useSubmit();
  const pageLink = (p: number) => {
    const n = new URLSearchParams(sp);
    n.set("page", String(p));
    return `?${n}`;
  };
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold md:text-2xl">ลูกค้า</h1>
      <Form onChange={(e) => submit(e.currentTarget, { replace: true })}>
        <input type="search" name="q" defaultValue={sp.get("q") ?? ""} placeholder="ค้นหาอีเมล / ชื่อ" className="input" />
      </Form>
      <ul className="space-y-2">
        {customers.map((c) => (
          <li key={c.id}>
            <Link to={`/admin/customers/${c.id}`} className={`card flex items-center gap-3 p-3 hover:border-brand-500 ${c.isActive ? "" : "opacity-60"}`}>
              <Avatar name={c.name} email={c.email} url={c.avatarUrl} className="h-10 w-10" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{c.name || "-"}</div>
                <div className="truncate text-xs text-slate-500">{c.email}</div>
                <div className="text-xs text-slate-400">
                  สมัคร {formatDate(c.createdAt)} · เข้าล่าสุด {formatDate(c.lastLoginAt)}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 text-xs">
                <span>ซื้อ {c.paidOrders} ครั้ง</span>
                {!c.isActive && <span className="badge bg-rose-100 text-rose-700">ระงับ</span>}
                {!c.verified && <span className="badge bg-amber-100 text-amber-800">ยังไม่ยืนยันอีเมล</span>}
                {!!c.google && <span className="badge bg-slate-100 text-slate-600">Google</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {!customers.length && <p className="py-12 text-center text-slate-500">ไม่พบลูกค้า</p>}
      <div className="flex justify-between">
        {page > 1 ? <Link to={pageLink(page - 1)} className="btn-outline">← ก่อนหน้า</Link> : <span />}
        {hasMore && <Link to={pageLink(page + 1)} className="btn-outline">ถัดไป →</Link>}
      </div>
    </div>
  );
}
