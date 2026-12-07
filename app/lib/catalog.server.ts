import { and, asc, desc, eq, exists, gte, like, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { stockCounts } from "./orders.server";
import { SLUG_MAX } from "./limits";

export type ProductCard = {
  id: number;
  name: string;
  slug: string;
  image: string | null;
  price: number;
  compareAtPrice: number | null;
  durationDays: number | null;
  screenInfo: string | null;
  soldCount: number;
  categoryId: number | null;
  stock: number;
};

const cardColumns = {
  id: schema.products.id,
  name: schema.products.name,
  slug: schema.products.slug,
  image: schema.products.image,
  price: schema.products.price,
  compareAtPrice: schema.products.compareAtPrice,
  durationDays: schema.products.durationDays,
  screenInfo: schema.products.screenInfo,
  soldCount: schema.products.soldCount,
  categoryId: schema.products.categoryId,
};

async function withStock<T extends { id: number }>(rows: T[]) {
  const stock = await stockCounts(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, stock: stock.get(r.id) ?? 0 }));
}

/** หมวดที่แสดงหน้าร้าน: เปิดใช้งาน และมีสินค้าที่เปิดขายอย่างน้อย 1 รายการ */
export async function activeCategories() {
  return getDb()
    .select()
    .from(schema.categories)
    .where(
      and(
        eq(schema.categories.isActive, true),
        exists(
          getDb()
            .select({ x: schema.products.id })
            .from(schema.products)
            .where(and(eq(schema.products.categoryId, schema.categories.id), eq(schema.products.isActive, true))),
        ),
      ),
    )
    .orderBy(asc(schema.categories.sortOrder), asc(schema.categories.name));
}

export type ProductQuery = {
  q?: string;
  cat?: string;
  min?: number;
  max?: number;
  sort?: "popular" | "price_asc" | "price_desc" | "new";
  inStock?: boolean;
};

export async function searchProducts(query: ProductQuery): Promise<ProductCard[]> {
  const db = getDb();
  const conds: SQL[] = [eq(schema.products.isActive, true)];
  if (query.q) {
    const term = `%${query.q.replace(/[%_]/g, "")}%`;
    conds.push(or(like(schema.products.name, term), like(schema.products.description, term))!);
  }
  if (query.cat) {
    const [cat] = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(eq(schema.categories.slug, query.cat));
    conds.push(eq(schema.products.categoryId, cat?.id ?? -1));
  }
  if (query.min != null) conds.push(gte(schema.products.price, query.min));
  if (query.max != null) conds.push(lte(schema.products.price, query.max));

  const order =
    query.sort === "price_asc"
      ? [asc(schema.products.price)]
      : query.sort === "price_desc"
        ? [desc(schema.products.price)]
        : query.sort === "new"
          ? [desc(schema.products.id)]
          : [desc(schema.products.soldCount), asc(schema.products.sortOrder)];

  const rows = await db
    .select(cardColumns)
    .from(schema.products)
    .where(and(...conds))
    .orderBy(...order)
    .limit(200);
  const out = await withStock(rows);
  // สินค้าหมดไว้ท้ายสุด
  const sorted = out.sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));
  return query.inStock ? sorted.filter((p) => p.stock > 0) : sorted;
}

export async function homeSections() {
  const db = getDb();
  const [featured, bestSellers, newest] = await Promise.all([
    db
      .select(cardColumns)
      .from(schema.products)
      .where(and(eq(schema.products.isActive, true), eq(schema.products.isFeatured, true)))
      .orderBy(asc(schema.products.sortOrder), desc(schema.products.id))
      .limit(8),
    db
      .select(cardColumns)
      .from(schema.products)
      .where(eq(schema.products.isActive, true))
      .orderBy(desc(schema.products.soldCount))
      .limit(8),
    db
      .select(cardColumns)
      .from(schema.products)
      .where(eq(schema.products.isActive, true))
      .orderBy(desc(schema.products.id))
      .limit(8),
  ]);
  const all = await withStock([...featured, ...bestSellers, ...newest]);
  const byId = new Map(all.map((p) => [p.id, p]));
  const pick = (rows: { id: number }[]) => rows.map((r) => byId.get(r.id)!);
  return { featured: pick(featured), bestSellers: pick(bestSellers), newest: pick(newest) };
}

export async function getProductBySlug(slug: string) {
  const db = getDb();
  const [row] = await db
    .select({
      ...cardColumns,
      description: schema.products.description,
      categoryName: schema.categories.name,
      categorySlug: schema.categories.slug,
    })
    .from(schema.products)
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(and(eq(schema.products.slug, slug), eq(schema.products.isActive, true)))
    .limit(1);
  if (!row) return null;
  const [p] = await withStock([row]);
  return p;
}

export function slugify(input: string): string {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .slice(0, SLUG_MAX) // ลิงก์ไม่ยาวเกิน (ชื่อยาวมาก ๆ ทำให้ URL ยาวผิดปกติ)
    .replace(/^-+|-+$/g, "");
  return s || `item-${Date.now().toString(36)}`;
}

/** จำนวนสินค้าที่เปิดขายต่อหมวด (slug → จำนวน) ใช้แสดงในการ์ดแอปหน้าแรก */
export async function productCountByCategory(): Promise<Record<string, number>> {
  const rows = await getDb()
    .select({ slug: schema.categories.slug, n: sql<number>`count(*)` })
    .from(schema.products)
    .innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(eq(schema.products.isActive, true))
    .groupBy(schema.categories.slug);
  return Object.fromEntries(rows.map((r) => [r.slug, Number(r.n)]));
}
