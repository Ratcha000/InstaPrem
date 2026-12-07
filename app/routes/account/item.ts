import { data } from "react-router";
import type { Route } from "./+types/item";
import { requireCustomer } from "~/lib/auth.server";
import { itemDetail } from "~/lib/tickets.server";

/** รายละเอียดสินค้า 1 ชิ้น (รหัส + เรื่องแจ้งปัญหาของชิ้นนี้) — โหลดเมื่อกด "รายละเอียด" เท่านั้น */
export async function loader({ request, params }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  const item = await itemDetail(customer.id, Number(params.id));
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  // คืน error เป็นข้อมูล (ไม่ throw) เพื่อให้ fetcher แสดงในกล่องรายละเอียด แทนการเด้งไปหน้า error
  if (!item) return data({ ok: false as const, error: "ไม่พบสินค้านี้ในบัญชีของคุณ" }, { status: 404, headers });
  return data({ ok: true as const, item }, { headers });
}
