import { Form, Link, useSearchParams, useSubmit } from "react-router";
import type { Route } from "./+types/audit";
import { and, desc, eq, like, or, type SQL } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireAdmin } from "~/lib/auth.server";
import { formatDate } from "~/components/ui";

const ENTITIES: Record<string, string> = {
  order: "ออเดอร์",
  product: "สินค้า",
  stock: "สต็อก",
  category: "หมวดหมู่",
  settings: "ตั้งค่าร้าน",
  admin: "ทีมงาน",
  auth: "เข้าสู่ระบบ",
};
const PAGE = 50;

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request, "master");
  const sp = new URL(request.url).searchParams;
  const entity = sp.get("entity") ?? "";
  const q = sp.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const conds: SQL[] = [];
  if (entity in ENTITIES) conds.push(eq(schema.auditLogs.entity, entity));
  if (q) conds.push(or(like(schema.auditLogs.summary, `%${q}%`), like(schema.auditLogs.adminEmail, `%${q}%`))!);
  const rows = await getDb()
    .select()
    .from(schema.auditLogs)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.auditLogs.id))
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  return { logs: rows.slice(0, PAGE), hasMore: rows.length > PAGE, page };
}

function Changes({ before, after }: { before: string | null; after: string | null }) {
  const b = before ? (JSON.parse(before) as Record<string, unknown>) : {};
  const a = after ? (JSON.parse(after) as Record<string, unknown>) : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  if (!keys.length) return null;
  const show = (v: unknown) => (v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v));
  return (
    <table className="mt-2 w-full text-xs">
      <tbody>
        {keys.map((k) => (
          <tr key={k} className="align-top">
            <td className="w-28 py-0.5 pr-2 text-slate-500">{k}</td>
            <td className="break-all py-0.5 text-rose-700 line-through decoration-rose-300">{show(b[k])}</td>
            <td className="px-1 text-slate-400">→</td>
            <td className="break-all py-0.5 text-emerald-700">{show(a[k])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Audit({ loaderData }: Route.ComponentProps) {
  const { logs, hasMore, page } = loaderData;
  const [sp] = useSearchParams();
  const submit = useSubmit();
  const pageLink = (p: number) => {
    const n = new URLSearchParams(sp);
    n.set("page", String(p));
    return `?${n}`;
  };
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold md:text-2xl">ประวัติการแก้ไข</h1>
      <Form className="flex gap-2" onChange={(e) => submit(e.currentTarget, { replace: true })}>
        <input type="search" name="q" defaultValue={sp.get("q") ?? ""} placeholder="ค้นหา ผู้ทำ / รายละเอียด" className="input flex-1" />
        <select name="entity" defaultValue={sp.get("entity") ?? ""} className="input w-36">
          <option value="">ทุกประเภท</option>
          {Object.entries(ENTITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Form>
      <ul className="card divide-y divide-slate-100">
        {logs.map((l) => (
          <li key={l.id} className="p-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="badge bg-slate-100 text-slate-700">{ENTITIES[l.entity] ?? l.entity}</span>
              <span className={`font-medium ${l.action.includes("failed") ? "text-rose-700" : ""}`}>{l.summary}</span>
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {l.adminEmail} · {formatDate(l.createdAt, true)} · IP {l.ip}
            </div>
            <Changes before={l.before} after={l.after} />
          </li>
        ))}
        {!logs.length && <li className="p-8 text-center text-slate-500">ไม่มีประวัติ</li>}
      </ul>
      <div className="flex justify-between">
        {page > 1 ? <Link to={pageLink(page - 1)} className="btn-outline">← ใหม่กว่า</Link> : <span />}
        {hasMore && <Link to={pageLink(page + 1)} className="btn-outline">เก่ากว่า →</Link>}
      </div>
    </div>
  );
}
