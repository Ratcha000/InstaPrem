import { useState } from "react";
import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/product-edit";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit, diff } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { slugify } from "~/lib/catalog.server";
import { SLUG_MAX } from "~/lib/limits";
import { isUniqueError } from "~/lib/db-errors";
import { formatBaht, parseBaht, satangToBahtString } from "~/lib/money";
import { deleteObject, putImage } from "~/lib/storage.server";
import { Alert, imgUrl } from "~/components/ui";
import { ImageInput } from "~/components/image-input";

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireAdmin(request, "products:view");
  const db = getDb();
  const categories = await db.select().from(schema.categories).orderBy(asc(schema.categories.sortOrder));
  if (params.id === "new") return { product: null, categories };
  const [product] = await db.select().from(schema.products).where(eq(schema.products.id, Number(params.id)));
  if (!product) throw data("ไม่พบสินค้า", { status: 404 });
  return { product, categories };
}

/** ส่วนลดเป็นบาทหรือ % → ราคาขายจริง (สตางค์) */
/** ขอบเขตข้อมูลสินค้า — กันพิมพ์ผิด (เช่น ราคาเกินหลักแสน) และข้อความยาวจนหน้าร้านพัง */
const LIMITS = { name: 120, screenInfo: 100, description: 5000, maxPrice: 100_000_00, maxDays: 3650 } as const;

function applyDiscount(base: number, raw: string, unit: "baht" | "percent") {
  if (!raw || Number(raw) === 0) return { price: base, compareAtPrice: null };
  if (unit === "percent") {
    const pct = Number(raw);
    if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return { error: "ส่วนลดเปอร์เซ็นต์ต้องอยู่ระหว่าง 1–99" };
    return { price: Math.round((base * (100 - pct)) / 100), compareAtPrice: base };
  }
  const off = parseBaht(raw);
  if (off == null || off <= 0) return { error: "ส่วนลดไม่ถูกต้อง" };
  if (off >= base) return { error: "ส่วนลดต้องน้อยกว่าราคาปกติ" };
  return { price: base - off, compareAtPrice: base };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "products:edit");
  const db = getDb();
  const form = await request.formData();
  const isNew = params.id === "new";
  const id = Number(params.id);

  if (form.get("intent") === "delete" && !isNew) {
    const [hasOrders] = await db.select({ id: schema.orderItems.id }).from(schema.orderItems).where(eq(schema.orderItems.productId, id)).limit(1);
    if (hasOrders) return data({ error: "สินค้านี้มีประวัติการขายแล้ว ลบไม่ได้ — ให้ปิดการขายแทน" }, { status: 400 });
    const [p] = await db.delete(schema.products).where(eq(schema.products.id, id)).returning();
    await deleteObject(p?.image);
    if (p) await audit(admin, request, { action: "delete", entity: "product", entityId: id, summary: `ลบสินค้า ${p.name}`, before: p });
    return redirect("/admin/products");
  }

  const name = String(form.get("name") ?? "").trim();
  // ราคาปกติ + ส่วนลด (ไม่บังคับ) → เก็บเป็น ราคาขายจริง (price) และ ราคาก่อนลด (compareAtPrice)
  const basePrice = parseBaht(form.get("basePrice") as string);
  const discountRaw = String(form.get("discount") ?? "").trim();
  const discountUnit = form.get("discountUnit") === "percent" ? "percent" : "baht";
  const duration = String(form.get("durationDays") ?? "").trim();
  if (!name) return data({ error: "กรุณากรอกชื่อสินค้า" }, { status: 400 });
  if (name.length > LIMITS.name) return data({ error: `ชื่อสินค้ายาวเกินไป (สูงสุด ${LIMITS.name} ตัวอักษร ตอนนี้ ${name.length})` }, { status: 400 });
  if (basePrice == null || basePrice <= 0) return data({ error: "ราคาไม่ถูกต้อง" }, { status: 400 });
  if (basePrice > LIMITS.maxPrice) return data({ error: `ราคาสูงเกินไป (สูงสุด ${formatBaht(LIMITS.maxPrice)}) — ตรวจสอบว่าพิมพ์เลขเกินหรือไม่` }, { status: 400 });
  if (duration && !(Number(duration) >= 0 && Number(duration) <= LIMITS.maxDays)) {
    return data({ error: `ระยะเวลาใช้งานต้องเป็นตัวเลข 0–${LIMITS.maxDays} วัน` }, { status: 400 });
  }
  if (String(form.get("description") ?? "").length > LIMITS.description) {
    return data({ error: `รายละเอียดยาวเกินไป (สูงสุด ${LIMITS.description.toLocaleString()} ตัวอักษร)` }, { status: 400 });
  }
  if (String(form.get("screenInfo") ?? "").trim().length > LIMITS.screenInfo) {
    return data({ error: `ข้อมูลจอ/โปรไฟล์ยาวเกินไป (สูงสุด ${LIMITS.screenInfo} ตัวอักษร)` }, { status: 400 });
  }
  const pricing = applyDiscount(basePrice, discountRaw, discountUnit);
  if ("error" in pricing) return data({ error: pricing.error }, { status: 400 });
  const { price, compareAtPrice } = pricing;
  const slugInput = String(form.get("slug") ?? "").trim();

  const values = {
    name,
    // ว่างไว้ = สร้างจากชื่อ (สินค้าใหม่) หรือคงลิงก์เดิม (แก้ไข) เพื่อไม่ให้ลิงก์ที่แชร์ไปแล้วเสีย
    ...(slugInput ? { slug: slugify(slugInput) } : isNew ? { slug: slugify(name) } : {}),
    categoryId: Number(form.get("categoryId")) || null,
    description: String(form.get("description") ?? ""),
    price,
    compareAtPrice,
    durationDays: duration ? Math.max(0, Math.floor(Number(duration))) || null : null,
    screenInfo: String(form.get("screenInfo") ?? "").trim() || null,
    isActive: form.get("isActive") === "on",
    isFeatured: form.get("isFeatured") === "on",
    sortOrder: Math.max(-9999, Math.min(9999, Math.trunc(Number(form.get("sortOrder")) || 0))),
    updatedAt: Date.now(),
  };

  const file = form.get("image");
  let image: string | undefined;
  if (file instanceof File && file.size) {
    try {
      image = await putImage("products", file, 3 * 1024 * 1024, { enforceQuota: true });
    } catch (e) {
      return data({ error: (e as Error).message }, { status: 400 });
    }
  }

  try {
    if (isNew) {
      const [p] = await db.insert(schema.products).values({ ...values, slug: values.slug ?? slugify(name), image }).returning();
      await audit(admin, request, { action: "create", entity: "product", entityId: p.id, summary: `เพิ่มสินค้า ${p.name}`, after: values });
      return redirect(`/admin/products/${p.id}/stock?created=1`);
    }
    const [old] = await db.select().from(schema.products).where(eq(schema.products.id, id));
    if (!old) throw data("ไม่พบสินค้า", { status: 404 });
    const next = image ? { ...values, image } : values;
    await db.update(schema.products).set(next).where(eq(schema.products.id, id));
    if (image) await deleteObject(old.image);
    const d = diff(old as Record<string, unknown>, next);
    if (d.changed) await audit(admin, request, { action: "update", entity: "product", entityId: id, summary: `แก้ไขสินค้า ${name}`, before: d.before, after: d.after });
    return { ok: "บันทึกแล้ว" };
  } catch (e) {
    // บันทึกไม่สำเร็จ → ลบรูปที่เพิ่งอัปโหลด ไม่ให้ค้างใน R2
    if (image) await deleteObject(image).catch(() => {});
    if (isUniqueError(e)) return data({ error: "ชื่อในลิงก์ซ้ำกับสินค้าอื่น — เปิด “ตั้งค่าเพิ่มเติม” แล้วเปลี่ยนชื่อในลิงก์" }, { status: 400 });
    throw e;
  }
}

export default function ProductEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { product: p, categories } = loaderData;
  const busy = useNavigation().state === "submitting";
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/admin/products" className="text-sm text-slate-500">← สินค้าทั้งหมด</Link>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">{p ? "แก้ไขสินค้า" : "เพิ่มสินค้า"}</h1>
        {p && <Link to={`/admin/products/${p.id}/stock`} className="btn-outline">จัดการสต็อก →</Link>}
      </div>
      <Form method="post" encType="multipart/form-data" className="card space-y-4 p-4" key={p?.updatedAt ?? "new"}>
        <ImageInput name="image" current={imgUrl(p?.image)} aspect={4 / 3} maxSize={1200} />
        <div>
          <label className="label">ชื่อสินค้า *</label>
          <input name="name" required maxLength={LIMITS.name} defaultValue={p?.name} placeholder="Netflix Premium 1 เดือน (จอส่วนตัว)" className="input" />
        </div>
        <PriceFields price={p?.price} compareAtPrice={p?.compareAtPrice} />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">ระยะเวลา (วัน)</label>
            <input name="durationDays" inputMode="numeric" defaultValue={p?.durationDays ?? ""} placeholder="30" className="input" />
          </div>
          <div>
            <label className="label">จอ / โปรไฟล์</label>
            <input name="screenInfo" maxLength={LIMITS.screenInfo} defaultValue={p?.screenInfo ?? ""} placeholder="1 จอ · โปรไฟล์ส่วนตัว" className="input" />
          </div>
        </div>
        <div>
          <label className="label">หมวดหมู่</label>
          <select name="categoryId" defaultValue={p?.categoryId ?? ""} className="input">
            <option value="">— ไม่มีหมวด —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {!categories.length && <p className="mt-1 text-xs text-slate-500">ยังไม่มีหมวดหมู่ — <Link to="/admin/categories" className="text-brand-700 underline">เพิ่มหมวดหมู่</Link></p>}
        </div>
        <div>
          <label className="label">รายละเอียด</label>
          <textarea name="description" rows={5} maxLength={LIMITS.description} defaultValue={p?.description} className="input" placeholder="รายละเอียด, วิธีใช้งาน, เงื่อนไขการรับประกัน" />
        </div>
        <details className="rounded-xl border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-600">ตั้งค่าเพิ่มเติม (ไม่ต้องกรอกก็ได้)</summary>
          <div className="mt-3 space-y-3">
            <div>
              <label className="label">ชื่อในลิงก์สินค้า</label>
              <input name="slug" maxLength={SLUG_MAX} placeholder={p?.slug ?? "สร้างจากชื่อสินค้าอัตโนมัติ"} className="input" />
              <p className="mt-1 text-xs text-slate-500">
                ท้ายลิงก์หน้าสินค้า เช่น /p/<b>{p?.slug ?? "netflix-1-เดือน"}</b> — เว้นว่างไว้ระบบจะ{p ? "ใช้ลิงก์เดิม" : "สร้างจากชื่อให้"}
              </p>
            </div>
            <div>
              <label className="label">ลำดับการแสดง</label>
              <input name="sortOrder" inputMode="numeric" defaultValue={p?.sortOrder ?? 0} className="input" />
              <p className="mt-1 text-xs text-slate-500">เลขน้อยแสดงก่อน ใช้จัดลำดับในหมวด “แนะนำ” หน้าแรก — ปกติปล่อยเป็น 0</p>
            </div>
          </div>
        </details>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={p?.isActive ?? true} className="h-5 w-5 accent-brand-600" /> เปิดขาย</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isFeatured" defaultChecked={p?.isFeatured ?? false} className="h-5 w-5 accent-brand-600" /> สินค้าแนะนำ (หน้าแรก)</label>
        </div>
        {actionData && "error" in actionData && <Alert kind="error">{actionData.error}</Alert>}
        {actionData && "ok" in actionData && <Alert kind="success">{actionData.ok}</Alert>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "กำลังบันทึก…" : p ? "บันทึก" : "สร้างสินค้า แล้วไปเพิ่มสต็อก"}</button>
      </Form>
      {p && (
        <Form method="post" onSubmit={(e) => { if (!confirm("ลบสินค้านี้ถาวร?")) e.preventDefault(); }}>
          <button name="intent" value="delete" className="btn-ghost w-full text-rose-600">ลบสินค้า</button>
        </Form>
      )}
    </div>
  );
}

function PriceFields({ price, compareAtPrice }: { price?: number; compareAtPrice?: number | null }) {
  const initialBase = compareAtPrice && price != null && compareAtPrice > price ? compareAtPrice : price;
  const initialOff = compareAtPrice && price != null && compareAtPrice > price ? compareAtPrice - price : 0;
  const [base, setBase] = useState(initialBase != null ? satangToBahtString(initialBase) : "");
  const [discount, setDiscount] = useState(initialOff ? satangToBahtString(initialOff) : "");
  const [unit, setUnit] = useState<"baht" | "percent">("baht");

  const b = parseBaht(base);
  const d = Number(discount) || 0;
  const final = b == null ? null : unit === "percent" ? Math.round((b * (100 - Math.min(d, 100))) / 100) : b - (parseBaht(discount) ?? 0);
  const valid = final != null && final > 0;

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">ราคาปกติ (บาท) *</label>
          <input name="basePrice" required inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} placeholder="169" className="input" />
        </div>
        <div>
          <label className="label">ส่วนลด <span className="font-normal text-slate-400">(ไม่บังคับ)</span></label>
          <div className="flex">
            <input name="discount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" className="input rounded-r-none" />
            <select name="discountUnit" value={unit} onChange={(e) => setUnit(e.target.value as "baht" | "percent")} className="input w-20 rounded-l-none border-l-0 px-2" aria-label="หน่วยส่วนลด">
              <option value="baht">บาท</option>
              <option value="percent">%</option>
            </select>
          </div>
        </div>
      </div>
      {b != null && d > 0 && (
        <p className={`text-sm ${valid ? "text-slate-600" : "text-rose-600"}`}>
          {valid ? (
            <>ลูกค้าจ่าย <b className="text-brand-700">{formatBaht(final!)}</b> <span className="text-slate-400 line-through">{formatBaht(b)}</span></>
          ) : (
            "ส่วนลดต้องน้อยกว่าราคาปกติ"
          )}
        </p>
      )}
    </div>
  );
}
