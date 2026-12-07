import { Form, Link, useNavigate, useSearchParams, useSubmit } from "react-router";
import type { Route } from "./+types/orders";
import { and, desc, eq, like, or, type SQL } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireAdmin } from "~/lib/auth.server";
import { formatBaht } from "~/lib/money";
import { ORDER_STATUS, StatusBadge, formatDate } from "~/components/ui";

const PAGE = 30;

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request, "orders:view");
  const sp = new URL(request.url).searchParams;
  const status = sp.get("status") ?? "";
  const q = sp.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const conds: SQL[] = [];
  if (status in ORDER_STATUS) conds.push(eq(schema.orders.status, status as any));
  if (q) conds.push(or(like(schema.orders.code, `%${q.toUpperCase()}%`), like(schema.orders.email, `%${q.toLowerCase()}%`))!);
  const rows = await getDb()
    .select()
    .from(schema.orders)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.orders.id))
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  return { orders: rows.slice(0, PAGE), hasMore: rows.length > PAGE, page };
}

export default function AdminOrders({ loaderData }: Route.ComponentProps) {
  const { orders, hasMore, page } = loaderData;
  const [sp] = useSearchParams();
  const submit = useSubmit();
  const navigate = useNavigate();
  const status = sp.get("status") ?? "";
  const pageLink = (p: number) => {
    const n = new URLSearchParams(sp);
    n.set("page", String(p));
    return `?${n}`;
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold md:text-2xl">ออเดอร์</h1>
      <Form className="flex gap-2" onChange={(e) => submit(e.currentTarget, { replace: true })}>
        <input type="search" name="q" defaultValue={sp.get("q") ?? ""} placeholder="ค้นหาเลขออเดอร์ / อีเมล" className="input flex-1" />
        <select name="status" defaultValue={status} className="input w-36">
          <option value="">ทุกสถานะ</option>
          {Object.entries(ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </Form>

      {/* มือถือ: การ์ด · จอใหญ่: ตาราง */}
      <ul className="space-y-2 md:hidden">
        {orders.map((o) => (
          <li key={o.id}>
            <Link to={`/admin/orders/${o.id}`} className="card flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <div className="font-semibold">{o.code}</div>
                <div className="truncate text-xs text-slate-500">{o.email}</div>
                <div className="text-xs text-slate-400">{formatDate(o.createdAt, true)}</div>
              </div>
              <div className="text-right">
                <div className="font-bold">{formatBaht(o.total)}</div>
                <StatusBadge status={o.status} />
              </div>
              <span className="-ml-1 shrink-0 text-lg text-slate-400" aria-hidden>›</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr><th className="p-3">เลขออเดอร์</th><th className="p-3">อีเมล</th><th className="p-3">ยอด</th><th className="p-3">สถานะ</th><th className="p-3">วันที่</th><th className="p-3"><span className="sr-only">ดูรายละเอียด</span></th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {orders.map((o) => (
              <tr
                key={o.id}
                className="group cursor-pointer hover:bg-slate-50"
                onClick={(e) => {
                  // กดตรงไหนของแถวก็เปิดออเดอร์ (ยกเว้นกดลิงก์เอง หรือกำลังลากเลือกข้อความเพื่อคัดลอก)
                  if ((e.target as HTMLElement).closest("a") || window.getSelection()?.toString()) return;
                  const url = `/admin/orders/${o.id}`;
                  if (e.metaKey || e.ctrlKey) window.open(url, "_blank");
                  else navigate(url);
                }}
              >
                <td className="p-3 font-semibold"><Link to={`/admin/orders/${o.id}`} className="text-brand-700">{o.code}</Link></td>
                <td className="p-3">{o.email}</td>
                <td className="p-3">{formatBaht(o.total)}</td>
                <td className="p-3"><StatusBadge status={o.status} /></td>
                <td className="p-3 text-slate-500">{formatDate(o.createdAt, true)}</td>
                <td className="p-3 text-right">
                  <Link to={`/admin/orders/${o.id}`} className="whitespace-nowrap text-xs font-medium text-brand-700 group-hover:underline">
                    ดูรายละเอียด ›
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!orders.length && <p className="py-12 text-center text-slate-500">ไม่มีออเดอร์</p>}
      <div className="flex justify-between">
        {page > 1 ? <Link to={pageLink(page - 1)} className="btn-outline">← ก่อนหน้า</Link> : <span />}
        {hasMore && <Link to={pageLink(page + 1)} className="btn-outline">ถัดไป →</Link>}
      </div>
    </div>
  );
}
