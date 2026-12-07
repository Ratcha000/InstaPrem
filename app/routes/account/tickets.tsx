import { Link, useSearchParams } from "react-router";
import type { Route } from "./+types/tickets";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireCustomer } from "~/lib/auth.server";
import { TICKET_TOPICS } from "~/lib/tickets";
import { Alert, TicketStatusBadge, formatDate } from "~/components/ui";

export async function loader({ request }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  const tickets = await getDb()
    .select({
      code: schema.tickets.code,
      productName: schema.tickets.productName,
      topic: schema.tickets.topic,
      status: schema.tickets.status,
      customerUnread: schema.tickets.customerUnread,
      updatedAt: schema.tickets.updatedAt,
    })
    .from(schema.tickets)
    .where(eq(schema.tickets.customerId, customer.id))
    .orderBy(desc(schema.tickets.updatedAt))
    .limit(100);
  return { tickets };
}

export function meta() {
  return [{ title: "แจ้งปัญหา" }];
}

export default function Tickets({ loaderData }: Route.ComponentProps) {
  const { tickets } = loaderData;
  const created = Number(useSearchParams()[0].get("created")) || 0;
  return (
    <div>
      {created > 0 && (
        <div className="mb-3">
          <Alert kind="success">ส่งเรื่องแจ้งปัญหาแล้ว {created} ชิ้น — แยกเป็นเรื่องละชิ้นด้านล่าง ติดตามสถานะได้ทีละเรื่อง</Alert>
        </div>
      )}
      <p className="mb-3 text-sm text-slate-500">
        ต้องการแจ้งปัญหาใหม่? ไปที่ <Link to="/account" className="font-medium text-brand-700">สินค้าของฉัน</Link> แล้วติ๊กเลือกสินค้า (เลือกได้หลายชิ้น) แล้วกด "แจ้งปัญหา"
      </p>
      {!tickets.length && <div className="card py-12 text-center text-slate-500">ยังไม่มีเรื่องที่แจ้ง</div>}
      <ul className="space-y-2">
        {tickets.map((t) => (
          <li key={t.code}>
            <Link to={`/account/tickets/${t.code}`} className="card flex items-center gap-3 p-4 hover:border-brand-500">
              {t.customerUnread && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500" aria-label="มีอัปเดตใหม่" />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{t.productName}</div>
                <div className="text-xs text-slate-500">{t.code} · {TICKET_TOPICS[t.topic]}</div>
                <div className="text-xs text-slate-400">อัปเดต {formatDate(t.updatedAt, true)}</div>
              </div>
              <TicketStatusBadge status={t.status} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
