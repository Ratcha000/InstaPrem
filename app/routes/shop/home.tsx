import { Link, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/home";
import { homeSections, productCountByCategory } from "~/lib/catalog.server";
import { CategoryLogo, ProductCard, type CardProduct } from "~/components/ui";
import { Icon, type IconName } from "~/components/icons";
import { HeroRing, heroItems } from "~/components/hero-ring";
import { Reveal, useTilt } from "~/components/motion";
import { brandFor } from "~/lib/brands";
import type { loader as layoutLoader } from "./layout";

export async function loader() {
  const [sections, counts] = await Promise.all([homeSections(), productCountByCategory()]);
  return { ...sections, counts };
}

export function headers({ parentHeaders }: Route.HeadersArgs) {
  // login อยู่ = มีข้อมูลผู้ใช้ใน header → ห้าม cache แบบสาธารณะ
  const parent = parentHeaders.get("Cache-Control");
  if (parent?.includes("private")) return { "Cache-Control": parent };
  return { "Cache-Control": "public, max-age=30, s-maxage=30", Vary: "Cookie" };
}

function SectionHead({ eyebrow, title, link }: { eyebrow?: string; title: string; link?: string }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        {eyebrow && <div className="text-xs font-semibold uppercase tracking-wider text-brand-600">{eyebrow}</div>}
        <h2 className="text-xl font-bold tracking-tight md:text-2xl">{title}</h2>
      </div>
      {link && (
        <Link to={link} className="shrink-0 text-sm font-medium text-brand-700 hover:underline">
          ดูทั้งหมด →
        </Link>
      )}
    </div>
  );
}

function Section({ eyebrow, title, link, products }: { eyebrow?: string; title: string; link?: string; products: CardProduct[] }) {
  if (!products.length) return null;
  return (
    <Reveal as="section" className="mt-14">
      <SectionHead eyebrow={eyebrow} title={title} link={link} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
        {products.map((p) => (
          <ProductCard key={p.id} p={p} />
        ))}
      </div>
    </Reveal>
  );
}

const PERKS: [IconName, string][] = [
  ["bolt", "ได้รหัสทันที"],
  ["lock", "ชำระปลอดภัย"],
  ["shield", "มีรับประกัน"],
];

function Hero({ shopName, tagline, categories }: { shopName?: string; tagline?: string; categories: { name: string; slug: string; icon: string | null }[] }) {
  return (
    <section className="relative isolate overflow-hidden rounded-[2rem] bg-slate-950 text-white shadow-2xl shadow-brand-900/30">
      {/* แสงเรืองพื้นหลัง */}
      <div className="glow-pulse pointer-events-none absolute -left-24 -top-24 -z-10 h-80 w-80 rounded-full bg-brand-600/50 blur-3xl" />
      <div className="glow-pulse pointer-events-none absolute -bottom-32 right-0 -z-10 h-96 w-96 rounded-full bg-fuchsia-500/35 blur-3xl [animation-delay:-3s]" />
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(rgba(255,255,255,0.08)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />

      <div className="grid items-center lg:grid-cols-[1fr_1.1fr]">
        <div className="relative order-2 px-6 pb-8 sm:px-10 lg:order-1 lg:py-16 lg:pl-14 lg:pr-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90 ring-1 ring-white/15 backdrop-blur">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            ระบบส่งรหัสอัตโนมัติ 24 ชม.
          </span>
          <h1 className="mt-4 text-3xl font-bold leading-[1.15] tracking-tight sm:text-4xl lg:text-5xl">
            ดูหนัง ฟังเพลง <span className="whitespace-nowrap">ครบทุกแอป</span>
            <br />
            <span className="text-gradient">ในราคาที่คุ้มกว่า</span>
          </h1>
          <p className="mt-4 max-w-md text-base text-white/70 sm:text-lg">{tagline || shopName}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              to="/products"
              className="btn group bg-white px-6 text-slate-900 shadow-lg shadow-fuchsia-500/20 hover:bg-white/90"
            >
              เลือกซื้อเลย
              <span className="transition-transform group-hover:translate-x-1">→</span>
            </Link>
            <a href="#apps" className="btn bg-white/10 px-6 text-white ring-1 ring-white/20 hover:bg-white/15">
              ดูแอปทั้งหมด
            </a>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/75">
            {PERKS.map(([i, t]) => (
              <li key={t} className="flex items-center gap-1.5">
                <Icon name={i} className="h-4 w-4 text-fuchsia-300" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative order-1 h-[300px] sm:h-[380px] lg:order-2 lg:h-[520px]">
          <HeroRing categories={categories} />
        </div>
      </div>
    </section>
  );
}

function LogoMarquee({ categories }: { categories: { name: string; slug: string; icon: string | null }[] }) {
  const items = heroItems(categories);
  // ไม่ซ้ำโลโก้เดิมในแถบ
  const unique = items.filter((it, i) => items.findIndex((x) => x.image === it.image) === i);
  const row = [...unique, ...unique, ...unique];
  return (
    <div className="marquee relative mt-8 overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]" aria-hidden>
      <div className="marquee-track flex w-max gap-10">
        {[...row, ...row].map((it, i) => (
          <div key={i} className="flex items-center gap-2.5 opacity-70 grayscale transition hover:opacity-100 hover:grayscale-0">
            <img src={it.image} alt="" width={36} height={36} loading="lazy" className="h-9 w-9 rounded-[22%]" />
            <span className="whitespace-nowrap text-sm font-semibold text-slate-600">{it.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AppCard({ c, count }: { c: { name: string; slug: string; icon: string | null }; count: number }) {
  const ref = useTilt<HTMLAnchorElement>(10);
  const color = brandFor(c.name, c.slug)?.color ?? "#8b5cf6";
  return (
    <Link
      ref={ref}
      to={`/products?cat=${encodeURIComponent(c.slug)}`}
      className="tilt shine group relative flex flex-col items-center gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm transition-shadow hover:shadow-xl"
      style={{ "--brand": color } as React.CSSProperties}
    >
      <div
        className="pointer-events-none absolute inset-x-0 -top-10 h-24 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-60"
        style={{ background: color }}
      />
      <div className="relative text-3xl transition-transform duration-300 group-hover:-translate-y-1 group-hover:scale-105">
        <CategoryLogo icon={c.icon} name={c.name} className="h-14 w-14 rounded-[22%] shadow-md md:h-16 md:w-16" />
      </div>
      <div className="relative">
        <div className="font-semibold">{c.name}</div>
        <div className="text-xs text-slate-500">{count} รายการ</div>
      </div>
    </Link>
  );
}

const STEPS: [IconName, string, string][] = [
  ["grid", "เลือกแพ็กเกจ", "เลือกแอปและระยะเวลาที่ต้องการ ดูจำนวนคงเหลือได้ทันที"],
  ["receipt", "โอน หรือ สแกน QR", "ชำระผ่านพร้อมเพย์หรือบัญชีธนาคาร แล้วแนบสลิป"],
  ["sparkle", "รับรหัสทันที", "ระบบตรวจสลิปอัตโนมัติ แสดงอีเมล รหัสผ่าน และวันหมดอายุ"],
];

export default function Home({ loaderData }: Route.ComponentProps) {
  const shop = useRouteLoaderData<typeof layoutLoader>("routes/shop/layout");
  const { featured, bestSellers, newest, counts } = loaderData;
  const categories = shop?.categories ?? [];
  const empty = !featured.length && !bestSellers.length;

  return (
    <>
      <Hero shopName={shop?.shopName} tagline={shop?.tagline} categories={categories} />
      <LogoMarquee categories={categories} />

      {categories.length > 0 && (
        <Reveal as="section" className="mt-12">
          <div id="apps" className="scroll-mt-24" />
          <SectionHead eyebrow="Apps" title="เลือกตามแอป" link="/products" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-5">
            {categories.map((c) => (
              <AppCard key={c.slug} c={c} count={counts[c.slug] ?? 0} />
            ))}
          </div>
        </Reveal>
      )}

      {empty && <p className="mt-12 text-center text-slate-500">ยังไม่มีสินค้า เพิ่มสินค้าได้ที่หลังบ้าน</p>}
      <Section eyebrow="Featured" title="แนะนำสำหรับคุณ" products={featured} />
      <Section eyebrow="Best sellers" title="ขายดี" link="/products?sort=popular" products={bestSellers} />
      <Section eyebrow="New" title="มาใหม่" link="/products?sort=new" products={newest} />

      <Reveal as="section" className="mt-16">
        <SectionHead eyebrow="How it works" title="ซื้อง่ายใน 3 ขั้นตอน" />
        <ol className="grid gap-3 md:grid-cols-3 md:gap-4">
          {STEPS.map(([icon, title, desc], i) => (
            <li key={title} className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5">
              <span className="absolute -right-2 -top-6 text-8xl font-black text-slate-100 select-none">{i + 1}</span>
              <div className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-fuchsia-500 text-white shadow-lg shadow-brand-600/25">
                <Icon name={icon} className="h-5 w-5" />
              </div>
              <h3 className="relative mt-4 font-semibold">{title}</h3>
              <p className="relative mt-1 text-sm text-slate-500">{desc}</p>
            </li>
          ))}
        </ol>
      </Reveal>

      <Reveal as="section" className="mt-14">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-fuchsia-500 px-6 py-10 text-center text-white md:py-14">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.12)_1px,transparent_1px)] [background-size:18px_18px]" />
          <h2 className="relative text-2xl font-bold md:text-3xl">พร้อมเริ่มดูแล้วหรือยัง</h2>
          <p className="relative mx-auto mt-2 max-w-md text-white/85">สั่งซื้อวันนี้ ได้รหัสภายในไม่กี่นาที ตรวจสอบคำสั่งซื้อย้อนหลังได้ด้วยอีเมล</p>
          <Link to="/products" className="btn relative mt-6 bg-white px-8 text-brand-700 hover:bg-brand-50">
            ไปที่ร้านค้า
          </Link>
        </div>
      </Reveal>
    </>
  );
}
