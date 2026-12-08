import type { Route } from "./+types/copy";
import { requireCustomer } from "~/lib/auth.server";
import { credentialText } from "~/lib/credential-text";
import { ownedCredentials } from "~/lib/tickets.server";
import { copyTemplate, getSettings } from "~/lib/settings.server";

/** ข้อความรหัสของสินค้าที่เลือก (?item=1&item=2…) สำหรับคัดลอก — ส่งเฉพาะชิ้นที่เป็นของลูกค้าคนนี้ */
export async function loader({ request }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  const ids = new URL(request.url).searchParams.getAll("item").map(Number);
  const [items, s] = await Promise.all([ownedCredentials(customer.id, ids), getSettings()]);
  const headers = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!items.length) return new Response("ไม่พบสินค้าที่เลือก", { status: 404, headers });
  return new Response(credentialText(items, copyTemplate(s), { customerName: customer.name, shopName: s.shopName, contactLine: s.contactLine }), { headers });
}
