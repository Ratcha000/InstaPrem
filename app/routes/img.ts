import type { Route } from "./+types/img";
import { getObject } from "~/lib/storage.server";

/** เสิร์ฟรูปสินค้า/โลโก้หมวดจาก R2 (key เป็น uuid จึง cache ได้ตลอด) */
export async function loader({ params }: Route.LoaderArgs) {
  const key = params["*"];
  if (!key || !/^(products|categories)\//.test(key)) throw new Response("Not found", { status: 404 });
  const obj = await getObject(key);
  if (!obj) throw new Response("Not found", { status: 404 });
  return new Response(obj.body, {
    headers: {
      "Content-Type": obj.httpMetadata?.contentType ?? "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: obj.httpEtag,
    },
  });
}
