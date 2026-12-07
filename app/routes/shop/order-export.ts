import { data } from "react-router";
import type { Route } from "./+types/order-export";
import { getCustomer } from "~/lib/auth.server";
import { getDelivery, getOrderByToken } from "~/lib/orders.server";
import { TICKET_RESOLUTION, isClosed } from "~/lib/tickets";
import { latestTicketsForOrder } from "~/lib/tickets.server";
import { buildXlsx, type Sheet } from "~/lib/xlsx";

const dateTH = (ms: number | null) =>
  ms ? new Date(ms).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" }) : "";

/** /order/:token/export — รหัสสินค้าทั้งออเดอร์เป็นไฟล์ Excel แยกชีตตามหมวดหมู่ */
export async function loader({ request, params }: Route.LoaderArgs) {
  const found = await getOrderByToken(params.token);
  if (!found || found.order.status !== "paid") throw data("ไม่พบคำสั่งซื้อที่ชำระแล้ว", { status: 404 });
  const { order } = found;
  const delivery = await getDelivery(order.id);

  // สถานะแจ้งปัญหาแสดงเฉพาะเจ้าของออเดอร์ที่ login อยู่
  const customer = await getCustomer(request);
  const tickets = customer && order.customerId === customer.id ? await latestTicketsForOrder(customer.id, order.id) : null;

  const header = ["ลำดับ", "สินค้า", "อีเมล / ชื่อผู้ใช้", "รหัสผ่าน", "จอ / โปรไฟล์", "PIN", "วันหมดอายุ", "หมายเหตุ"];
  const widths = [7, 30, 32, 20, 16, 8, 16, 30];
  if (tickets) {
    header.push("สถานะ");
    widths.push(30);
  }

  const groups = new Map<string, typeof delivery>();
  for (const d of delivery) groups.set(d.categoryName, [...(groups.get(d.categoryName) ?? []), d]);

  const sheets: Sheet[] = [...groups].map(([category, items]) => ({
    name: category,
    header,
    widths,
    rows: items.map((d, i) => {
      const row: (string | number | null)[] = [
        i + 1,
        d.productName,
        d.credential.email ?? "",
        d.credential.password ?? "",
        d.credential.profile ?? d.screenInfo ?? "",
        d.credential.pin ?? "",
        dateTH(d.expiresAt),
        d.credential.note ?? "",
      ];
      if (tickets) {
        const t = tickets.get(d.id);
        row.push(
          !t ? "ปกติ" : !isClosed(t.status) ? `กำลังแจ้งปัญหา (${t.code})` : `${t.resolution ? TICKET_RESOLUTION[t.resolution] : "ปิดเรื่อง"} (${t.code})`,
        );
      }
      return row;
    }),
  }));

  return new Response(buildXlsx(sheets), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${order.code}.xlsx"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    },
  });
}
