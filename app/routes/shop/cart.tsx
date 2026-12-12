import { useEffect } from "react";
import type { Route } from "./+types/cart";
import { Link, useFetcher } from "react-router";
import { cart, useCart } from "~/lib/cart";
import { formatBaht } from "~/lib/money";
import { Alert, ProductImage } from "~/components/ui";
import type { loader as cartApi } from "../api.cart";
import { Icon } from "~/components/icons";
import { XMAS, XmasEmptyArt } from "~/components/xmas";
import { shopUI } from "~/lib/shop-ui";

export function meta() {
  return [{ title: "ตะกร้าสินค้า" }];
}

/** ดึงราคา/สต็อกล่าสุดของตะกร้าจาก server */
export function useCartQuote(lines: { productId: number; qty: number }[]) {
  const fetcher = useFetcher<typeof cartApi>();
  const key = JSON.stringify(lines);
  useEffect(() => {
    if (lines.length) fetcher.load(`/api/cart?items=${encodeURIComponent(key)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { items: lines.length ? fetcher.data?.items : [], loading: fetcher.state !== "idle" || (lines.length > 0 && !fetcher.data) };
}

function Cart() {
  const lines = useCart();
  const { items, loading } = useCartQuote(lines);
  const total = items?.reduce((s, i) => s + i.lineTotal, 0) ?? 0;
  const problems = items?.filter((i) => i.qty > i.stock) ?? [];
  const missing = items && lines.length > items.length;

  if (!lines.length) {
    return (
      <div className="py-20 text-center">
        {XMAS ? <XmasEmptyArt name="ginger" /> : <Icon name="cart" className="mx-auto h-14 w-14 text-slate-300" />}
        <p className="mt-4 text-slate-500">ตะกร้าว่างเปล่า</p>
        <Link to="/products" className="btn-primary mt-6">เลือกซื้อสินค้า</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4 text-xl font-bold">ตะกร้าสินค้า</h1>
      {missing && <div className="mb-3"><Alert kind="warn">บางรายการถูกปิดการขายแล้วและจะไม่ถูกนำไปคิดเงิน</Alert></div>}
      <ul className="card divide-y divide-slate-100">
        {(items ?? []).map((i) => (
          <li key={i.id} className="flex gap-3 p-3">
            <ProductImage src={i.image} name={i.name} className="h-16 w-16 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <Link to={`/p/${i.slug}`} className="line-clamp-2 text-sm font-semibold">{i.name}</Link>
              <div className="text-sm text-slate-500">{formatBaht(i.price)} / ชิ้น</div>
              {i.qty > i.stock && (
                <div className="text-xs font-medium text-rose-600">{i.stock ? `เหลือเพียง ${i.stock} ชิ้น` : "สินค้าหมด"}</div>
              )}
              <div className="mt-2 flex items-center gap-2">
                <div className="flex items-center rounded-lg border border-slate-300">
                  <button className="h-9 w-9" onClick={() => cart.set(i.id, i.qty - 1)} aria-label="ลด">−</button>
                  <span className="w-7 text-center text-sm font-semibold tabular-nums">{i.qty}</span>
                  <button className="h-9 w-9" disabled={i.qty >= Math.min(i.stock, 10)} onClick={() => cart.set(i.id, i.qty + 1)} aria-label="เพิ่ม">+</button>
                </div>
                <button className="ml-auto text-sm text-rose-600" onClick={() => cart.remove(i.id)}>ลบ</button>
              </div>
            </div>
            <div className="text-right text-sm font-bold">{formatBaht(i.lineTotal)}</div>
          </li>
        ))}
        {loading && !items?.length && <li className="p-6 text-center text-slate-400">กำลังโหลด…</li>}
      </ul>

      <div className="card mt-4 p-4">
        <div className="flex justify-between text-lg font-bold">
          <span>ยอดรวม</span>
          <span className="text-brand-700">{formatBaht(total)}</span>
        </div>
        <Link
          to="/checkout"
          className={`btn-primary mt-4 w-full ${problems.length || !items?.length ? "pointer-events-none opacity-50" : ""}`}
          aria-disabled={problems.length > 0}
        >
          ดำเนินการต่อ
        </Link>
        {problems.length > 0 && <p className="mt-2 text-center text-xs text-rose-600">กรุณาปรับจำนวนสินค้าที่เกินสต็อก</p>}
      </div>
    </div>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/cart.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("cart", Cart);
export type PageProps = Route.ComponentProps;
