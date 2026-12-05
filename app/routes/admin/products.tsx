import { Form, Link, useSearchParams, useSubmit } from "react-router";
import type { Route } from "./+types/products";
import { and, asc, desc, eq, like, type SQL } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { requireAdmin } from "~/lib/auth.server";
import { formatBaht } from "~/lib/money";
import { stockCounts } from "~/lib/orders.server";
import { ProductImage } from "~/components/ui";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request, "products:view");
  const sp = new URL(request.url).searchParams;
  const q = sp.get("q")?.trim();
  const cat = Number(sp.get("cat")) || null;
  const conds: SQL[] = [];
  if (q) conds.push(like(schema.products.name, `%${q}%`));
  if (cat) conds.push(eq(schema.products.categoryId, cat));
  const db = getDb();
  const [products, categories, stock] = await Promise.all([
    db
      .select({
        id: schema.products.id,
        name: schema.products.name,
        image: schema.products.image,
        price: schema.products.price,
        isActive: schema.products.isActive,
        isFeatured: schema.products.isFeatured,
        soldCount: schema.products.soldCount,
        categoryName: schema.categories.name,
      })
      .from(schema.products)
      .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(schema.products.isActive), asc(schema.products.sortOrder), desc(schema.products.id)),
    db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).orderBy(asc(schema.categories.sortOrder)),
    stockCounts(),
  ]);
  return { products: products.map((p) => ({ ...p, stock: stock.get(p.id) ?? 0 })), categories };
}

export default function AdminProducts({ loaderData }: Route.ComponentProps) {
  const { products, categories } = loaderData;
  const [sp] = useSearchParams();
  const submit = useSubmit();
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold md:text-2xl">สินค้า & สต็อก</h1>
        <Link to="/admin/products/new" className="btn-primary">+ เพิ่มสินค้า</Link>
      </div>
      <Form className="flex gap-2" onChange={(e) => submit(e.currentTarget, { replace: true })}>
        <input type="search" name="q" defaultValue={sp.get("q") ?? ""} placeholder="ค้นหาสินค้า" className="input flex-1" />
        <select name="cat" defaultValue={sp.get("cat") ?? ""} className="input w-36">
          <option value="">ทุกหมวด</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Form>
      <ul className="grid gap-2 lg:grid-cols-2">
        {products.map((p) => (
          <li key={p.id} className={`card flex items-center gap-3 p-3 ${p.isActive ? "" : "opacity-60"}`}>
            <ProductImage src={p.image} name={p.name} className="h-14 w-14 shrink-0 rounded-xl" />
            <Link to={`/admin/products/${p.id}`} className="min-w-0 flex-1">
              <div className="truncate font-semibold">{p.name}{p.isFeatured && <span className="badge ml-2 bg-brand-100 text-brand-700">แนะนำ</span>}</div>
              <div className="text-xs text-slate-500">{p.categoryName ?? "ไม่มีหมวด"} · {formatBaht(p.price)} · ขายแล้ว {p.soldCount}</div>
              {!p.isActive && <span className="badge bg-slate-200 text-slate-600">ปิดการขาย</span>}
            </Link>
            <Link
              to={`/admin/products/${p.id}/stock`}
              className={`badge shrink-0 px-3 py-1.5 text-sm ${p.stock === 0 ? "bg-rose-100 text-rose-700" : p.stock <= 3 ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}
            >
              สต็อก {p.stock}
            </Link>
          </li>
        ))}
      </ul>
      {!products.length && <p className="py-12 text-center text-slate-500">ยังไม่มีสินค้า</p>}
    </div>
  );
}
