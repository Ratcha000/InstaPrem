import type { Route } from "./+types/api.cart";
import { parseCart, quoteCart } from "~/lib/orders.server";

/** ดึงราคา/สต็อกล่าสุดของสินค้าในตะกร้า: /api/cart?items=[{"productId":1,"qty":2}] */
export async function loader({ request }: Route.LoaderArgs) {
  const lines = parseCart(new URL(request.url).searchParams.get("items"));
  const items = await quoteCart(lines);
  return { items };
}
