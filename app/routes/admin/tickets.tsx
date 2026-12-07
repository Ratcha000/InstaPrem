import { Form, Link, useSearchParams, useSubmit } from "react-router";
import type { Route } from "./+types/tickets";
import { and, desc, eq, inArray, like, or, type SQL } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireAdmin } from "~/lib/auth.server";
import { TICKET_STATUS, TICKET_TOPICS, type TicketStatus } from "~/lib/tickets";
import { TicketStatusBadge, formatDate } from "~/components/ui";

const PAGE = 30;

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request, "tickets:view");
  const sp = new URL(request.url).searchParams;
  const status = sp.get("status") ?? "active";
  const q = sp.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const conds: SQL[] = [];
  if (status === "active") conds.push(inArray(schema.tickets.status, ["open", "in_progress"]));
  else if (Object.hasOwn(TICKET_STATUS, status)) conds.push(eq(schema.tickets.status, status as TicketStatus));
  if (q) {
    conds.push(
      or(
        like(schema.tickets.code, `%${q.toUpperCase()}%`),
        like(schema.customers.email, `%${q.toLowerCase()}%`),
        like(schema.tickets.productName, `%${q}%`),
      )!,
    );
  }
  const rows = await getDb()
    .select({
      id: schema.tickets.id,
      code: schema.tickets.code,
      productName: schema.tickets.productName,
      topic: schema.tickets.topic,
      status: schema.tickets.status,
      adminUnread: schema.tickets.adminUnread,
      updatedAt: schema.tickets.updatedAt,
      email: schema.customers.email,
    })
    .from(schema.tickets)
    .innerJoin(schema.customers, eq(schema.customers.id, schema.tickets.customerId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.tickets.adminUnread), desc(schema.tickets.updatedAt))
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  return { tickets: rows.slice(0, PAGE), hasMore: rows.length > PAGE, page };
}

export default function AdminTickets({ loaderData }: Route.ComponentProps) {
  const { tickets, hasMore, page } = loaderData;
  const [sp] = useSearchParams();
  const submit = useSubmit();
  const pageLink = (p: number) => {
    const n = new URLSearchParams(sp);
    n.set("page", String(p));
    return `?${n}`;
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold md:text-2xl">แจ้งปัญหา</h1>
      <Form className="flex gap-2" onChange={(e) => submit(e.currentTarget, { replace: true })}>
        <input type="search" name="q" defaultValue={sp.get("q") ?? ""} placeholder="ค้นหาเลขเรื่อง / อีเมล / สินค้า" className="input flex-1" />
        <select name="status" defaultValue={sp.get("status") ?? "active"} className="input w-40">
          <option value="active">ยังไม่ปิด</option>
          <option value="all">ทั้งหมด</option>
          {Object.entries(TICKET_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </Form>

      <ul className="space-y-2">
        {tickets.map((t) => (
          <li key={t.id}>
            <Link to={`/admin/tickets/${t.id}`} className="card flex items-center gap-3 p-3 hover:border-brand-500">
              {t.adminUnread && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500" aria-label="มีข้อความใหม่" />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{t.productName}</div>
                <div className="truncate text-xs text-slate-500">{t.code} · {TICKET_TOPICS[t.topic]} · {t.email}</div>
                <div className="text-xs text-slate-400">อัปเดต {formatDate(t.updatedAt, true)}</div>
              </div>
              <TicketStatusBadge status={t.status} />
            </Link>
          </li>
        ))}
      </ul>
      {!tickets.length && <p className="py-12 text-center text-slate-500">ไม่มีเรื่องแจ้งปัญหา</p>}
      <div className="flex justify-between">
        {page > 1 ? <Link to={pageLink(page - 1)} className="btn-outline">← ก่อนหน้า</Link> : <span />}
        {hasMore && <Link to={pageLink(page + 1)} className="btn-outline">ถัดไป →</Link>}
      </div>
    </div>
  );
}
