import { Form, data, useNavigation } from "react-router";
import type { Route } from "./+types/categories";
import { asc, eq } from "drizzle-orm";
import { getDb, rawDb, schema } from "~/db/client.server";
import { APP_PRESETS } from "~/lib/app-presets";
import { audit, diff } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { slugify } from "~/lib/catalog.server";
import { CATEGORY_NAME_MAX, SLUG_MAX } from "~/lib/limits";
import { isUniqueError } from "~/lib/db-errors";
import { can } from "~/lib/permissions";
import { deleteObject, putImage } from "~/lib/storage.server";
import { Alert, CategoryLogo, imgUrl } from "~/components/ui";
import { ImageInput } from "~/components/image-input";
import { Icon } from "~/components/icons";

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "categories:view");
  const [categories, counts] = await Promise.all([
    getDb().select().from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id)),
    rawDb()
      .prepare(`SELECT category_id AS id, COUNT(*) AS n, SUM(is_active) AS active FROM products GROUP BY category_id`)
      .all<{ id: number; n: number; active: number }>(),
  ]);
  const map = new Map(counts.results.map((r) => [r.id, r]));
  const names = new Set(categories.map((c) => c.name.toLowerCase()));
  return {
    canEdit: can(admin, "categories:edit"),
    presets: APP_PRESETS.filter((p) => !names.has(p.toLowerCase())),
    categories: categories.map((c) => ({ ...c, products: map.get(c.id)?.n ?? 0, activeProducts: map.get(c.id)?.active ?? 0 })),
  };
}

async function nextSort() {
  const r = await rawDb().prepare("SELECT COALESCE(MAX(sort_order),0) AS max FROM categories").first<{ max: number }>();
  return (r?.max ?? 0) + 1;
}

async function uploadLogo(form: FormData) {
  const file = form.get("logo");
  if (file instanceof File && file.size) return putImage("categories", file, 1024 * 1024, { enforceQuota: true });
  return undefined;
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "categories:edit");
  const db = getDb();
  const form = await request.formData();
  const intent = form.get("intent");
  const id = Number(form.get("id"));
  const name = String(form.get("name") ?? "").trim();
  if (name.length > CATEGORY_NAME_MAX) return data({ error: `ชื่อหมวดยาวเกินไป (สูงสุด ${CATEGORY_NAME_MAX} ตัวอักษร)` }, { status: 400 });
  let uploaded: string | undefined; // โลโก้ที่อัปโหลดในคำขอนี้ — ลบทิ้งถ้าบันทึกไม่สำเร็จ

  try {
    if (intent === "presets") {
      const picked = form.getAll("preset").map(String).filter((p) => (APP_PRESETS as readonly string[]).includes(p));
      if (!picked.length) return data({ error: "เลือกแอปอย่างน้อย 1 รายการ" }, { status: 400 });
      const existing = new Set((await db.select({ name: schema.categories.name }).from(schema.categories)).map((c) => c.name.toLowerCase()));
      let sort = await nextSort();
      const toAdd = picked.filter((p) => !existing.has(p.toLowerCase()));
      for (const p of toAdd) await db.insert(schema.categories).values({ name: p, slug: slugify(p), sortOrder: sort++ });
      await audit(admin, request, { action: "create", entity: "category", summary: `เพิ่มหมวดจากรายการแอป: ${toAdd.join(", ")}`, after: { names: toAdd } });
      return { ok: `เพิ่ม ${toAdd.length} หมวดแล้ว — หมวดจะแสดงหน้าร้านเมื่อมีสินค้าเปิดขายในหมวดนั้น` };
    }
    if (intent === "create") {
      if (!name) return data({ error: "กรุณากรอกชื่อแอป/หมวดหมู่" }, { status: 400 });
      const icon = (uploaded = await uploadLogo(form));
      const [c] = await db.insert(schema.categories).values({ name, icon, slug: slugify(String(form.get("slug") || name)), sortOrder: await nextSort() }).returning();
      await audit(admin, request, { action: "create", entity: "category", entityId: c.id, summary: `เพิ่มหมวด ${name}`, after: { name, slug: c.slug } });
      return { ok: `เพิ่มหมวด “${name}” แล้ว` };
    }
    if (intent === "update") {
      if (!name) return data({ error: "กรุณากรอกชื่อหมวดหมู่" }, { status: 400 });
      const [old] = await db.select().from(schema.categories).where(eq(schema.categories.id, id));
      if (!old) return data({ error: "ไม่พบหมวด" }, { status: 404 });
      const logo = (uploaded = await uploadLogo(form));
      const removeLogo = form.get("removeLogo") === "on";
      const next = {
        name,
        slug: slugify(String(form.get("slug") || name)),
        isActive: form.get("isActive") === "on",
        ...(logo ? { icon: logo } : removeLogo ? { icon: null } : {}),
      };
      await db.update(schema.categories).set(next).where(eq(schema.categories.id, id));
      if ((logo || removeLogo) && old.icon?.startsWith("categories/")) await deleteObject(old.icon);
      const d = diff(old as Record<string, unknown>, next);
      if (d.changed) await audit(admin, request, { action: "update", entity: "category", entityId: id, summary: `แก้ไขหมวด ${name}`, before: d.before, after: d.after });
      return { ok: "บันทึกแล้ว" };
    }
    if (intent === "delete") {
      const [gone] = await db.delete(schema.categories).where(eq(schema.categories.id, id)).returning();
      if (gone?.icon?.startsWith("categories/")) await deleteObject(gone.icon);
      if (gone) await audit(admin, request, { action: "delete", entity: "category", entityId: id, summary: `ลบหมวด ${gone.name}`, before: gone });
      return { ok: "ลบหมวดหมู่แล้ว (สินค้าในหมวดจะกลายเป็นไม่มีหมวด)" };
    }
    if (intent === "up" || intent === "down") {
      const all = await db.select({ id: schema.categories.id }).from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id));
      const idx = all.findIndex((c) => c.id === id);
      const swap = intent === "up" ? idx - 1 : idx + 1;
      if (idx < 0 || swap < 0 || swap >= all.length) return null;
      [all[idx], all[swap]] = [all[swap], all[idx]];
      await db.batch(all.map((c, i) => db.update(schema.categories).set({ sortOrder: i }).where(eq(schema.categories.id, c.id))) as [any, ...any[]]);
      return null;
    }
  } catch (e) {
    if (uploaded) await deleteObject(uploaded).catch(() => {});
    if (isUniqueError(e)) return data({ error: "ชื่อลิงก์ (slug) ซ้ำกับหมวดอื่น" }, { status: 400 });
    if (e instanceof Error && /รองรับ|ใหญ่เกิน|พื้นที่เก็บรูป/.test(e.message)) return data({ error: e.message }, { status: 400 });
    throw e;
  }
  return data({ error: "คำสั่งไม่ถูกต้อง" }, { status: 400 });
}

export default function Categories({ loaderData, actionData }: Route.ComponentProps) {
  const { categories, presets, canEdit } = loaderData;
  const busy = useNavigation().state === "submitting";
  const okKey = actionData && "ok" in actionData ? actionData.ok : "new";
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-bold md:text-2xl">หมวดหมู่ (แอป)</h1>
        <p className="text-sm text-slate-500">หมวดจะแสดงหน้าร้านเฉพาะเมื่อมีสินค้าเปิดขายในหมวดนั้นแล้ว</p>
      </div>
      {actionData && "error" in actionData && <Alert kind="error">{actionData.error}</Alert>}
      {actionData && "ok" in actionData && <Alert kind="success">{actionData.ok}</Alert>}

      {canEdit && presets.length > 0 && (
        <details className="card p-4" open={categories.length === 0}>
          <summary className="cursor-pointer font-semibold">เพิ่มจากรายชื่อแอปยอดนิยม</summary>
          <Form method="post" className="mt-3 space-y-3" key={okKey}>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <label key={p} className="cursor-pointer">
                  <input type="checkbox" name="preset" value={p} className="peer sr-only" />
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm peer-checked:border-brand-600 peer-checked:bg-brand-50 peer-checked:font-semibold peer-checked:text-brand-700">
                    {p}
                  </span>
                </label>
              ))}
            </div>
            <button name="intent" value="presets" className="btn-primary w-full" disabled={busy}>เพิ่มแอปที่เลือก</button>
          </Form>
        </details>
      )}

      {canEdit && (
        <Form method="post" encType="multipart/form-data" className="card space-y-3 p-4" key={`c-${okKey}`}>
          <h2 className="font-semibold">เพิ่มแอปอื่น</h2>
          <input name="name" required maxLength={CATEGORY_NAME_MAX} placeholder="ชื่อแอป เช่น Netflix" className="input" />
          <ImageInput name="logo" maxSize={256} aspect={1} rounded />
          <button name="intent" value="create" className="btn-primary w-full" disabled={busy}>เพิ่ม</button>
        </Form>
      )}

      <ul className="space-y-2">
        {categories.map((c, i) => (
          <li key={c.id} className={`card p-3 ${c.isActive ? "" : "opacity-60"}`}>
            <Form method="post" encType="multipart/form-data" className="space-y-3" key={`${c.id}-${c.name}-${c.slug}-${c.isActive}-${c.icon}`}>
              <input type="hidden" name="id" value={c.id} />
              <div className="flex items-center gap-3">
                {canEdit && (
                  <div className="flex flex-col">
                    <button name="intent" value="up" disabled={i === 0} className="text-slate-400 disabled:opacity-30" aria-label="เลื่อนขึ้น"><Icon name="chevronUp" className="h-4 w-4" /></button>
                    <button name="intent" value="down" disabled={i === categories.length - 1} className="text-slate-400 disabled:opacity-30" aria-label="เลื่อนลง"><Icon name="chevronDown" className="h-4 w-4" /></button>
                  </div>
                )}
                <CategoryLogo icon={c.icon} name={c.name} className="h-10 w-10 text-base" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{c.name}</div>
                  <div className="text-xs text-slate-500">
                    {c.products} สินค้า ·{" "}
                    {!c.isActive ? "ซ่อนอยู่" : c.activeProducts > 0 ? <span className="text-emerald-700">แสดงหน้าร้าน</span> : "ยังไม่แสดง (ไม่มีสินค้าเปิดขาย)"}
                  </div>
                </div>
              </div>
              {canEdit && (
                <details>
                  <summary className="cursor-pointer text-sm text-brand-700">แก้ไข</summary>
                  <div className="mt-3 space-y-3">
                    <input name="name" defaultValue={c.name} required maxLength={CATEGORY_NAME_MAX} className="input" aria-label="ชื่อ" />
                    <input name="slug" defaultValue={c.slug} maxLength={SLUG_MAX} className="input text-xs" aria-label="ชื่อลิงก์ (slug)" />
                    <ImageInput name="logo" current={c.icon?.startsWith("categories/") ? imgUrl(c.icon) : null} maxSize={256} aspect={1} rounded />
                    <div className="flex flex-wrap gap-4 text-sm">
                      <label className="flex items-center gap-2"><input type="checkbox" name="isActive" defaultChecked={c.isActive} className="h-4 w-4 accent-brand-600" /> แสดงหน้าร้าน</label>
                      {c.icon?.startsWith("categories/") && <label className="flex items-center gap-2"><input type="checkbox" name="removeLogo" className="h-4 w-4 accent-brand-600" /> ลบโลโก้</label>}
                    </div>
                    <div className="flex gap-2">
                      <button name="intent" value="update" className="btn-primary flex-1">บันทึก</button>
                      <button name="intent" value="delete" className="btn-outline text-rose-600"
                        onClick={(e) => { if (!confirm(`ลบหมวด “${c.name}”?`)) e.preventDefault(); }}>ลบ</button>
                    </div>
                  </div>
                </details>
              )}
            </Form>
          </li>
        ))}
      </ul>
      {!categories.length && <p className="py-8 text-center text-slate-500">ยังไม่มีหมวดหมู่ — เลือกจากรายชื่อแอปยอดนิยมด้านบน</p>}
    </div>
  );
}
