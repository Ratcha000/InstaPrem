import type { Route } from "./+types/slip";
import { requireAdmin } from "~/lib/auth.server";
import { getObject } from "~/lib/storage.server";

/** รูปสลิปดูได้เฉพาะ admin */
export async function loader({ request, params }: Route.LoaderArgs) {
  await requireAdmin(request, "orders:view");
  const key = params["*"];
  if (!key?.startsWith("slips/")) throw new Response("Not found", { status: 404 });
  const obj = await getObject(key);
  if (!obj) throw new Response("Not found", { status: 404 });
  return new Response(obj.body, {
    headers: {
      "Content-Type": obj.httpMetadata?.contentType ?? "image/jpeg",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
