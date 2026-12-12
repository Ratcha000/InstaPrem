import { Fragment } from "react";
import { Form, Link, useNavigation, useRouteLoaderData, useSubmit } from "react-router";
import type { Route } from "./+types/products";
import { searchProducts, type ProductQuery } from "~/lib/catalog.server";
import { parseBaht } from "~/lib/money";
import { CategoryLogo, ProductCard } from "~/components/ui";
import { HangingLights, XMAS, XmasEmptyArt } from "~/components/xmas";
import type { loader as layoutLoader } from "./layout";
import { shopUI } from "~/lib/shop-ui";

const SORTS = [
  ["popular", "ขายดี"],
  ["new", "มาใหม่"],
  ["price_asc", "ราคาต่ำ → สูง"],
  ["price_desc", "ราคาสูง → ต่ำ"],
] as const;

export async function loader({ request }: Route.LoaderArgs) {
  const sp = new URL(request.url).searchParams;
  const sort = sp.get("sort");
  const query: ProductQuery = {
    q: sp.get("q")?.trim().slice(0, 100) || undefined,
    cat: sp.get("cat") || undefined,
    min: parseBaht(sp.get("min")) ?? undefined,
    max: parseBaht(sp.get("max")) ?? undefined,
    sort: SORTS.some(([k]) => k === sort) ? (sort as ProductQuery["sort"]) : "popular",
    inStock: sp.get("instock") === "1",
  };
  return { products: await searchProducts(query), query: Object.fromEntries(sp) };
}

export function meta() {
  return [{ title: "สินค้าทั้งหมด" }];
}

function Products({ loaderData }: Route.ComponentProps) {
  const { products, query } = loaderData;
  const shop = useRouteLoaderData<typeof layoutLoader>("routes/shop/layout");
  const submit = useSubmit();
  const nav = useNavigation();
  const busy = nav.state === "loading" && nav.location?.pathname === "/products";
  const activeCat = shop?.categories.find((c) => c.slug === query.cat);
  const hasFilter = !!(query.q || query.cat || query.min || query.max || query.instock);

  return (
    <div className="md:grid md:grid-cols-[220px_1fr] md:gap-8">
      <Form
        method="get"
        onChange={(e) => submit(e.currentTarget, { preventScrollReset: true, replace: true })}
        className="mb-4 md:mb-0"
      >
        {query.q && <input type="hidden" name="q" value={query.q} />}

        {/* หมวดหมู่: มือถือเป็นแถบเลื่อน, จอใหญ่เป็นรายการ */}
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] md:mx-0 md:flex-col md:gap-1 md:px-0">
          <h3 className="mb-1 hidden text-sm font-semibold text-slate-500 md:block">หมวดหมู่</h3>
          {[{ slug: "", name: "ทั้งหมด", icon: null as string | null }, ...(shop?.categories ?? [])].map((c) => (
            <label
              key={c.slug}
              className={`relative flex shrink-0 cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm md:rounded-xl md:border-0 md:px-3 ${
                (query.cat ?? "") === c.slug ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : "border-slate-200 bg-white"
              }`}
            >
              <input type="radio" name="cat" value={c.slug} defaultChecked={(query.cat ?? "") === c.slug} className="sr-only" />
              {c.slug && <CategoryLogo icon={c.icon} name={c.name} className="h-5 w-5" />}
              {c.name}
            </label>
          ))}
        </div>

        <div className="mt-2 grid grid-cols-2 gap-2 md:mt-6 md:grid-cols-1">
          <select name="sort" defaultValue={query.sort ?? "popular"} className="input" aria-label="เรียงตาม">
            {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm">
            <input type="checkbox" name="instock" value="1" defaultChecked={query.instock === "1"} className="h-4 w-4 accent-brand-600" />
            เฉพาะที่มีของ
          </label>
          <div className="col-span-2 flex items-center gap-2 md:col-span-1">
            <input name="min" inputMode="decimal" placeholder="ราคาต่ำสุด" defaultValue={query.min} className="input" />
            <span className="text-slate-400">–</span>
            <input name="max" inputMode="decimal" placeholder="สูงสุด" defaultValue={query.max} className="input" />
          </div>
        </div>
      </Form>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-lg font-bold">
            {query.q ? `ผลการค้นหา “${query.q}”` : activeCat ? activeCat.name : "สินค้าทั้งหมด"}
            <span className="ml-2 text-sm font-normal text-slate-500">{products.length} รายการ</span>
          </h1>
          {hasFilter && <Link to="/products" className="text-sm text-brand-700">ล้างตัวกรอง</Link>}
        </div>
        {products.length > 0 && <HangingLights className="-mt-1 mb-2" />}
        <div className={`grid grid-cols-2 gap-3 transition-opacity sm:grid-cols-3 lg:grid-cols-4 ${busy ? "opacity-50" : ""}`}>
          {products.map((p, i) => (
            <Fragment key={p.id}>
              {/* คั่นทุก 12 ชิ้น (หารลงตัวทั้ง 2/3/4 คอลัมน์) */}
              {XMAS && i > 0 && i % 12 === 0 && <HangingLights seed={i / 12} className="col-span-full my-2" />}
              <ProductCard p={p} />
            </Fragment>
          ))}
        </div>
        {!products.length && (
          <div className="py-16 text-center text-slate-500">
            {XMAS && <XmasEmptyArt name="snowflake" className="opacity-70" />}
            <p>ไม่พบสินค้าที่ตรงกับเงื่อนไข</p>
          </div>
        )}
      </section>
    </div>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/products.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("products", Products);
export type PageProps = Route.ComponentProps;
