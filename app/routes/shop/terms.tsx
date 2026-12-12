import type { Route } from "./+types/terms";
import { getSettings } from "~/lib/settings.server";
import { shopUI } from "~/lib/shop-ui";

export async function loader() {
  const s = await getSettings();
  return { text: s.termsText, shopName: s.shopName };
}

export function meta() {
  return [{ title: "เงื่อนไขการใช้งาน" }];
}

function Terms({ loaderData }: Route.ComponentProps) {
  return (
    <article className="card mx-auto max-w-2xl p-6">
      <h1 className="mb-4 text-xl font-bold">เงื่อนไขการใช้งาน — {loaderData.shopName}</h1>
      <div className="whitespace-pre-line leading-relaxed text-slate-700">{loaderData.text}</div>
    </article>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/terms.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("terms", Terms);
export type PageProps = Route.ComponentProps;
