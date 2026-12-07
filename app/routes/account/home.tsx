import { Link } from "react-router";
import type { Route } from "./+types/home";
import { requireCustomer } from "~/lib/auth.server";
import { formatBaht } from "~/lib/money";
import { ordersByCustomer, purchasesByCustomer } from "~/lib/tickets.server";
import { ProductImage, StatusBadge, formatDate } from "~/components/ui";

export async function loader({ request }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  const [items, orders] = await Promise.all([purchasesByCustomer(customer.id), ordersByCustomer(customer.id)]);
  return { items, orders: orders.filter((o) => o.status !== "paid") };
}

export function meta() {
  return [{ title: "สินค้าของฉัน" }];
}

export default function AccountHome({ loaderData }: Route.ComponentProps) {
  const { items, orders } = loaderData;
  const now = Date.now();
  return (
    <div className="space-y-6">
      {orders.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">คำสั่งซื้อที่ยังไม่เสร็จ</h2>
          <ul className="space-y-2">
            {orders.map((o) => (
              <li key={o.code}>
                <Link to={`/order/${o.token}`} className="card flex items-center justify-between gap-3 p-4 hover:border-brand-500">
                  <div>
                    <div className="font-semibold">{o.code}</div>
                    <div className="text-xs text-slate-500">{formatDate(o.createdAt, true)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold">{formatBaht(o.total)}</div>
                    <StatusBadge status={o.status} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-2 font-semibold">สินค้าที่ซื้อแล้ว ({items.length})</h2>
        {!items.length && (
          <div className="card py-12 text-center text-slate-500">
            ยังไม่มีสินค้า
            <div className="mt-4"><Link to="/products" className="btn-primary">เลือกซื้อสินค้า</Link></div>
          </div>
        )}
        <ul className="space-y-2">
          {items.map((i) => {
            const expired = i.expiresAt != null && i.expiresAt < now;
            return (
              <li key={i.id} className="card flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <ProductImage src={i.image} name={i.productName} className="h-14 w-14 shrink-0 rounded-xl" />
                  <div className="min-w-0">
                    <div className="line-clamp-2 text-sm font-semibold">{i.productName}</div>
                    <div className="text-xs text-slate-500">
                      ออเดอร์ {i.orderCode} · ซื้อเมื่อ {formatDate(i.paidAt)}
                    </div>
                    {i.expiresAt && (
                      <div className={`text-xs ${expired ? "font-medium text-rose-600" : "text-slate-500"}`}>
                        {expired ? "หมดอายุแล้ว" : "หมดอายุ"} {formatDate(i.expiresAt)}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex gap-2 sm:shrink-0">
                  <Link to={`/order/${i.orderToken}`} className="btn-outline min-h-9 flex-1 text-xs sm:flex-none">ดูรหัส</Link>
                  {i.openTicket ? (
                    <Link to={`/account/tickets/${i.openTicket}`} className="btn min-h-9 flex-1 bg-amber-100 text-xs text-amber-800 sm:flex-none">ติดตามปัญหา</Link>
                  ) : (
                    <Link to={`/account/tickets/new?item=${i.id}`} className="btn-ghost min-h-9 flex-1 text-xs text-rose-600 sm:flex-none">แจ้งปัญหา</Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
