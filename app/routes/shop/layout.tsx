import { Outlet, data } from "react-router";
import type { Route } from "./+types/layout";
import { getCustomer } from "~/lib/auth.server";
import { activeCategories } from "~/lib/catalog.server";
import { getSettings } from "~/lib/settings.server";
import { customerUnreadCount } from "~/lib/tickets.server";
import { Lights, Snowfall, XMAS } from "~/components/xmas";
import { Footer, Header, MobileNav, shopLogo, type ShopChromeProps } from "~/components/shop-chrome";

export type { ShopChromeProps };

export async function loader({ request }: Route.LoaderArgs) {
  const [settings, categories, customer] = await Promise.all([getSettings(), activeCategories(), getCustomer(request)]);
  const unread = customer ? await customerUnreadCount(customer.id) : 0;
  return data(
    {
      shopName: settings.shopName,
      tagline: settings.tagline,
      contactLine: settings.contactLine,
      categories: categories.map((c) => ({ name: c.name, slug: c.slug, icon: c.icon })),
      customer: customer && { name: customer.name, email: customer.email, avatarUrl: customer.avatarUrl },
      unread,
    },
    // หน้าที่มีข้อมูลผู้ใช้ ห้าม cache แบบสาธารณะ
    customer ? { headers: { "Cache-Control": "private, no-store" } } : undefined,
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs) {
  const cc = loaderHeaders.get("Cache-Control");
  return cc ? { "Cache-Control": cc } : new Headers();
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    { title: loaderData?.shopName ?? "Shop" },
    { name: "description", content: loaderData?.tagline ?? "" },
  ];
}

/** โลโก้ร้านเป็น favicon ด้วย (ถ้ามี) */
export const links: Route.LinksFunction = () => (shopLogo ? [{ rel: "icon", href: shopLogo }] : []);

export default function ShopLayout({ loaderData }: Route.ComponentProps) {
  const chrome: ShopChromeProps = { ...loaderData, logo: shopLogo };
  return (
    <div className={`flex min-h-dvh flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 ${XMAS ? "theme-xmas" : ""}`}>
      <Snowfall />
      <Header {...chrome} />
      <Lights />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-8">
        <Outlet />
      </main>

      <Footer {...chrome} />
      <MobileNav {...chrome} />
    </div>
  );
}
