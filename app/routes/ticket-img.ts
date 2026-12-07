import type { Route } from "./+types/ticket-img";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { getAdmin, getCustomer } from "~/lib/auth.server";
import { can } from "~/lib/permissions";
import { getObject } from "~/lib/storage.server";
import { ticketIdFromImageKey } from "~/lib/tickets";

/** รูปแนบในเรื่องแจ้งปัญหา — ดูได้เฉพาะเจ้าของเรื่อง หรือแอดมินที่มีสิทธิ์ */
export async function loader({ request, params }: Route.LoaderArgs) {
  const key = params["*"];
  const ticketId = ticketIdFromImageKey(key);
  const notFound = () => new Response("Not found", { status: 404 });
  if (!ticketId) return notFound();

  const admin = await getAdmin(request);
  let allowed = !!admin && can(admin, "tickets:view");
  if (!allowed) {
    const customer = await getCustomer(request);
    if (customer) {
      const [t] = await getDb()
        .select({ id: schema.tickets.id })
        .from(schema.tickets)
        .where(and(eq(schema.tickets.id, ticketId), eq(schema.tickets.customerId, customer.id)));
      allowed = !!t;
    }
  }
  if (!allowed) return notFound();

  const obj = await getObject(key!);
  if (!obj) return notFound();
  return new Response(obj.body, {
    headers: {
      "Content-Type": obj.httpMetadata?.contentType ?? "image/webp",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
