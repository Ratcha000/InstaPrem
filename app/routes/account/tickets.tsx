import { Link, useSearchParams } from "react-router";
import type { Route } from "./+types/tickets";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireCustomer } from "~/lib/auth.server";
import { TICKET_TOPICS, isClosed } from "~/lib/tickets";
import { Alert, TicketStatusBadge, formatDate } from "~/components/ui";
import { Icon } from "~/components/icons";
import { XMAS, XmasEmptyArt } from "~/components/xmas";
import { shopUI } from "~/lib/shop-ui";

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

type Ticket = Route.ComponentProps["loaderData"]["tickets"][number];

function Tickets({ loaderData }: Route.ComponentProps) {
  const { tickets } = loaderData;
  const created = Number(useSearchParams()[0].get("created")) || 0;
  const open = tickets.filter((t) => !isClosed(t.status));
  const closed = tickets.filter((t) => isClosed(t.status));
  return (
    <div className="space-y-6">
      {created > 0 && <Alert kind="success">ส่งเรื่องแจ้งปัญหาแล้ว {created} ชิ้น แยกเป็นเรื่องละชิ้น ติดตามสถานะได้ทีละเรื่อง</Alert>}

      <div className="flex items-center gap-3 rounded-2xl bg-gradient-to-br from-brand-600 to-fuchsia-600 p-4 text-white shadow-sm">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
          <Icon name="support" className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">สินค้ามีปัญหา?</div>
          <div className="text-xs text-white/80">เลือกสินค้าที่ต้องการแจ้ง ได้หลายชิ้นพร้อมกัน</div>
        </div>
        <Link to="/account?select=1" className="btn shrink-0 bg-white text-brand-700 hover:bg-brand-50">
          แจ้งปัญหา
        </Link>
      </div>

      {!tickets.length && (
        <div className="card flex flex-col items-center px-6 py-12 text-center">
          {XMAS ? (
            <XmasEmptyArt name="bauble" />
          ) : (
            <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <Icon name="check" className="h-7 w-7" />
            </span>
          )}
          <p className="text-sm text-slate-500">ยังไม่มีเรื่องที่แจ้ง</p>
        </div>
      )}

      {open.length > 0 && <TicketGroup title="กำลังดำเนินการ" tickets={open} />}
      {closed.length > 0 && <TicketGroup title="ปิดเรื่องแล้ว" tickets={closed} muted />}
    </div>
  );
}

function TicketGroup({ title, tickets, muted }: { title: string; tickets: Ticket[]; muted?: boolean }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-slate-700">
        {title} <span className="font-normal text-slate-400">· {tickets.length}</span>
      </h2>
      <ul className="card divide-y divide-slate-100 overflow-hidden">
        {tickets.map((t) => (
          <li key={t.code}>
            <Link
              to={`/account/tickets/${t.code}`}
              className={`flex min-h-16 items-center gap-3 px-4 py-3 transition hover:bg-slate-50 ${t.customerUnread ? "bg-rose-50/40" : ""}`}
            >
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  muted ? "bg-slate-100 text-slate-400" : "bg-brand-50 text-brand-600"
                }`}
              >
                <Icon name="chat" className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`truncate text-sm ${t.customerUnread ? "font-bold" : "font-semibold"}`}>{t.productName}</span>
                  {t.customerUnread && <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" aria-label="มีอัปเดตใหม่" />}
                </div>
                <div className="truncate text-xs text-slate-500">{TICKET_TOPICS[t.topic]}</div>
                <div className="text-[11px] text-slate-400">
                  {t.code} · อัปเดต {formatDate(t.updatedAt, true)}
                </div>
              </div>
              <TicketStatusBadge status={t.status} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/tickets.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("tickets", Tickets);
export type PageProps = Route.ComponentProps;
