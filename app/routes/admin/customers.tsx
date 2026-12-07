import { Form, Link, useSearchParams, useSubmit } from "react-router";
import type { Route } from "./+types/customers";
import { desc, like, or, sql } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireAdmin } from "~/lib/auth.server";
import { formatBaht } from "~/lib/money";
import { can } from "~/lib/permissions";
import { Avatar, formatDate } from "~/components/ui";

const PAGE = 30;

// ต้องอ้าง "customers"."id" ตรง ๆ: ถ้าใส่ ${schema.customers.id} drizzle จะเขียนแค่ "id"
// ซึ่งใน subquery จะกลายเป็น o.id (นับผิดเป็น 0)
const paidOrdersSql = sql<number>`(SELECT COUNT(*) FROM orders o WHERE o.customer_id = "customers"."id" AND o.status = 'paid')`;
const spentSql = sql<number>`(SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.customer_id = "customers"."id" AND o.status = 'paid')`;
const lastPaidSql = sql<number | null>`(SELECT MAX(o.paid_at) FROM orders o WHERE o.customer_id = "customers"."id" AND o.status = 'paid')`;

const SORTS = { new: "สมัครล่าสุด", spent: "ซื้อมากสุด (ยอดเงิน)", orders: "ซื้อบ่อยสุด", recent: "ซื้อล่าสุด" } as const;
type Sort = keyof typeof SORTS;

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "customers:view");
  const money = can(admin, "orders:view");
  const sp = new URL(request.url).searchParams;
  const q = sp.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const sortParam = sp.get("sort") ?? "new";
  const sort: Sort = Object.hasOwn(SORTS, sortParam) && (money || sortParam === "new" || sortParam === "orders") ? (sortParam as Sort) : "new";
  const order = {
    new: [desc(schema.customers.id)],
    spent: [desc(spentSql), desc(schema.customers.id)],
    orders: [desc(paidOrdersSql), desc(schema.customers.id)],
    recent: [sql`${lastPaidSql} DESC NULLS LAST`, desc(schema.customers.id)],
  }[sort];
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
      paidOrders: paidOrdersSql,
      spent: spentSql,
      lastPaidAt: lastPaidSql,
    })
    .from(schema.customers)
    .where(q ? or(like(schema.customers.email, `%${q.toLowerCase()}%`), like(schema.customers.name, `%${q}%`)) : undefined)
    .orderBy(...order)
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  const customers = rows.slice(0, PAGE).map((c) => ({ ...c, spent: money ? c.spent : null }));
  return { customers, hasMore: rows.length > PAGE, page, sort, money };
}

export default function AdminCustomers({ loaderData }: Route.ComponentProps) {
  const { customers, hasMore, page, sort, money } = loaderData;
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
      <Form onChange={(e) => submit(e.currentTarget, { replace: true })} className="flex flex-col gap-2 sm:flex-row">
        <input type="search" name="q" defaultValue={sp.get("q") ?? ""} placeholder="ค้นหาอีเมล / ชื่อ" className="input" />
        <select name="sort" defaultValue={sort} className="input sm:w-56" aria-label="เรียงตาม">
          {Object.entries(SORTS)
            .filter(([k]) => money || k === "new" || k === "orders")
            .map(([k, label]) => (
              <option key={k} value={k}>เรียง: {label}</option>
            ))}
        </select>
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
                <span className={c.paidOrders ? "font-semibold" : "text-slate-400"}>ซื้อ {c.paidOrders} ครั้ง</span>
                {c.spent != null && c.spent > 0 && <span className="tabular-nums text-slate-600">{formatBaht(c.spent)}</span>}
                {c.lastPaidAt && <span className="text-slate-400">ล่าสุด {formatDate(c.lastPaidAt)}</span>}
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
