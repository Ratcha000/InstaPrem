import { useState } from "react";
import { Link, data, useNavigate } from "react-router";
import type { Route } from "./+types/product";
import { getProductBySlug } from "~/lib/catalog.server";
import { cart } from "~/lib/cart";
import { Price, ProductImage } from "~/components/ui";
import { useTilt } from "~/components/motion";
import { shopUI } from "~/lib/shop-ui";

function TiltImage({ src, name, hint }: { src: string | null; name: string; hint: string | null }) {
  const ref = useTilt<HTMLDivElement>(6);
  return (
    <div ref={ref} className="tilt shine relative overflow-hidden rounded-2xl shadow-xl shadow-slate-900/10 self-start">
      <ProductImage src={src} name={name} hint={hint} className="aspect-[4/3] w-full" />
    </div>
  );
}

export async function loader({ params }: Route.LoaderArgs) {
  const product = await getProductBySlug(params.slug);
  if (!product) throw data("ไม่พบสินค้า", { status: 404 });
  return { product };
}

export function meta({ loaderData }: Route.MetaArgs) {
  const p = loaderData?.product;
  return p ? [{ title: p.name }, { name: "description", content: p.description.slice(0, 160) }] : [];
}

function Product({ loaderData }: Route.ComponentProps) {
  const { product: p } = loaderData;
  const navigate = useNavigate();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const max = Math.min(p.stock, 10);
  const out = p.stock <= 0;

  return (
    <div className="pb-24 md:pb-0">
      <nav className="mb-3 text-sm text-slate-500">
        <Link to="/products">สินค้า</Link>
        {p.categoryName && (
          <> / <Link to={`/products?cat=${p.categorySlug}`}>{p.categoryName}</Link></>
        )}
      </nav>
      <div className="grid gap-6 md:grid-cols-2">
        <TiltImage src={p.image} name={p.name} hint={p.categoryName} />
        <div>
          <h1 className="text-xl font-bold md:text-2xl">{p.name}</h1>
          <Price price={p.price} compareAt={p.compareAtPrice} className="mt-2 text-2xl" />
          <div className="mt-3 flex gap-4 text-sm">
            <span className={out ? "font-semibold text-rose-600" : p.stock <= 3 ? "font-semibold text-amber-600" : "text-slate-600"}>
              {out ? "สินค้าหมด" : `เหลือ ${p.stock} ชิ้น`}
            </span>
            <span className="text-slate-500">ขายแล้ว {p.soldCount}</span>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
            {p.durationDays && (
              <div className="card p-3"><dt className="text-slate-500">ระยะเวลา</dt><dd className="font-semibold">{p.durationDays} วัน</dd></div>
            )}
            {p.screenInfo && (
              <div className="card p-3"><dt className="text-slate-500">จอ / โปรไฟล์</dt><dd className="font-semibold">{p.screenInfo}</dd></div>
            )}
          </dl>
          {p.description && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-slate-700">{p.description}</p>}

          <div className="fixed inset-x-0 bottom-16 z-20 border-t border-slate-200 bg-white p-3 md:static md:mt-6 md:border-0 md:bg-transparent md:p-0">
            <div className="mx-auto flex max-w-6xl items-center gap-2">
              <div className="flex items-center rounded-xl border border-slate-300 bg-white">
                <button type="button" className="h-11 w-10 text-lg" disabled={out || qty <= 1} onClick={() => setQty(qty - 1)} aria-label="ลด">−</button>
                <span className="w-8 text-center font-semibold tabular-nums">{qty}</span>
                <button type="button" className="h-11 w-10 text-lg" disabled={out || qty >= max} onClick={() => setQty(qty + 1)} aria-label="เพิ่ม">+</button>
              </div>
              <button
                type="button"
                className="btn-outline flex-1"
                disabled={out}
                onClick={() => {
                  cart.add(p.id, qty, max);
                  setAdded(true);
                  setTimeout(() => setAdded(false), 1500);
                }}
              >
                {added ? "เพิ่มแล้ว" : "ใส่ตะกร้า"}
              </button>
              <button
                type="button"
                className="btn-primary flex-1"
                disabled={out}
                onClick={() => navigate(`/checkout?buy=${p.id}&qty=${qty}`)}
              >
                ซื้อเลย
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/product.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("product", Product);
export type PageProps = Route.ComponentProps;
