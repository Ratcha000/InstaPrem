import { Link, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/home";
import { homeSections } from "~/lib/catalog.server";
import { CategoryLogo, ProductCard, type CardProduct } from "~/components/ui";
import { Icon, type IconName } from "~/components/icons";
import type { loader as layoutLoader } from "./layout";

export async function loader() {
  return homeSections();
}

export function headers() {
  return { "Cache-Control": "public, max-age=30, s-maxage=30" };
}

function Section({ title, link, products }: { title: string; link?: string; products: CardProduct[] }) {
  if (!products.length) return null;
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-end justify-between">
        <h2 className="text-lg font-bold md:text-xl">{title}</h2>
        {link && <Link to={link} className="text-sm font-medium text-brand-700">ดูทั้งหมด →</Link>}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {products.map((p) => <ProductCard key={p.id} p={p} />)}
      </div>
    </section>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const shop = useRouteLoaderData<typeof layoutLoader>("routes/shop/layout");
  const { featured, bestSellers, newest } = loaderData;
  const empty = !featured.length && !bestSellers.length;

  return (
    <>
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-fuchsia-500 px-6 py-10 text-white md:px-12 md:py-16">
        <div className="relative z-10 max-w-xl">
          <span className="badge gap-1 bg-white/20 text-white"><Icon name="bolt" className="h-3.5 w-3.5" /> ได้รหัสทันทีหลังชำระเงิน</span>
          <h1 className="mt-3 text-2xl font-bold leading-tight md:text-4xl">{shop?.shopName}</h1>
          <p className="mt-2 text-white/90 md:text-lg">{shop?.tagline}</p>
          <Link to="/products" className="btn mt-6 bg-white text-brand-700 hover:bg-brand-50">
            เลือกซื้อเลย
          </Link>
        </div>
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10" />
        <div className="absolute -bottom-20 right-24 h-48 w-48 rounded-full bg-white/10" />
      </section>

      {shop?.categories.length ? (
        <section className="mt-6">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
            {shop.categories.map((c) => (
              <Link
                key={c.slug}
                to={`/products?cat=${c.slug}`}
                className="flex shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-4 text-sm font-medium shadow-sm hover:border-brand-500"
              >
                <CategoryLogo icon={c.icon} name={c.name} />
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <div className="mt-6 grid grid-cols-3 gap-2 text-center text-xs md:text-sm">
        {([
          ["bolt", "ส่งรหัสอัตโนมัติ"],
          ["lock", "ชำระเงินปลอดภัย"],
          ["support", "มีการรับประกัน"],
        ] as [IconName, string][]).map(([i, t]) => (
          <div key={t} className="card px-2 py-3">
            <Icon name={i} className="mx-auto h-6 w-6 text-brand-600" />
            <div className="mt-1 font-medium text-slate-600">{t}</div>
          </div>
        ))}
      </div>

      {empty && <p className="mt-12 text-center text-slate-500">ยังไม่มีสินค้า — เพิ่มสินค้าได้ที่หลังบ้าน</p>}
      <Section title="แนะนำ" products={featured} />
      <Section title="ขายดี" link="/products?sort=popular" products={bestSellers} />
      <Section title="มาใหม่" link="/products?sort=new" products={newest} />
    </>
  );
}
