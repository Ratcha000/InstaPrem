import { Form, Link, data, useFetcher, useNavigation, useSearchParams } from "react-router";
import type { Route } from "./+types/stock";
import { and, asc, desc, eq, isNotNull, lte } from "drizzle-orm";
import { getDb, rawDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { can } from "~/lib/permissions";
import { decryptJson, encryptJson } from "~/lib/crypto.server";
import { unsellableSummary, type Credential } from "~/lib/orders.server";
import { maskLabel, parseDate, parseStockLines } from "~/lib/stock-parse";
import { Alert, formatDate } from "~/components/ui";
import { Pagination } from "~/components/pagination";

const PER_PAGE = 50;

const STATUS = {
  available: ["พร้อมขาย", "bg-emerald-100 text-emerald-800"],
  reserved: ["ถูกจอง", "bg-amber-100 text-amber-800"],
  sold: ["ขายแล้ว", "bg-slate-200 text-slate-600"],
  disabled: ["ปิดใช้งาน", "bg-rose-100 text-rose-700"],
} as const;

export async function loader({ request, params }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "products:view");
  const id = Number(params.id);
  const db = getDb();
  const sp = new URL(request.url).searchParams;
  const status = sp.get("status");
  const [product] = await db
    .select({ id: schema.products.id, name: schema.products.name, screenInfo: schema.products.screenInfo, durationDays: schema.products.durationDays })
    .from(schema.products)
    .where(eq(schema.products.id, id));
  if (!product) throw data("ไม่พบสินค้า", { status: 404 });
  // ชิ้นที่ "อายุไม่พอขาย": พร้อมขายแต่หมดอายุก่อน วันนี้ + จำนวนวันของสินค้า → ระบบจะไม่แจก (กฎเดียวกับ sellableWhere)
  const now = Date.now();
  const minExpiry = now + (product.durationDays ?? 0) * 86_400_000;
  const shortCond = and(
    eq(schema.stockItems.productId, id),
    eq(schema.stockItems.status, "available"),
    isNotNull(schema.stockItems.expiresAt),
    lte(schema.stockItems.expiresAt, minExpiry),
  );
  const where =
    status === "short"
      ? shortCond
      : status && status in STATUS
        ? and(eq(schema.stockItems.productId, id), eq(schema.stockItems.status, status as keyof typeof STATUS))
        : eq(schema.stockItems.productId, id);
  const shortCount = (await unsellableSummary(id))[0]?.n ?? 0;
  const { results } = await rawDb()
    .prepare(`SELECT status, COUNT(*) AS n FROM stock_items WHERE product_id = ? GROUP BY status`)
    .bind(id)
    .all<{ status: string; n: number }>();
  const counts = Object.fromEntries(results.map((r) => [r.status, r.n])) as Record<string, number>;
  const total = status === "short" ? shortCount : status && status in STATUS ? (counts[status] ?? 0) : results.reduce((s, r) => s + r.n, 0);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.get("page"))) || 1));
  const items = await db
    .select({ id: schema.stockItems.id, label: schema.stockItems.label, status: schema.stockItems.status, expiresAt: schema.stockItems.expiresAt, orderId: schema.stockItems.orderId, createdAt: schema.stockItems.createdAt })
    .from(schema.stockItems)
    .where(where)
    // มุมมอง "อายุไม่พอขาย" เรียงชิ้นที่หมดอายุเร็วสุดก่อน (ควรจัดการก่อน)
    .orderBy(status === "short" ? asc(schema.stockItems.expiresAt) : desc(schema.stockItems.id))
    .limit(PER_PAGE)
    .offset((page - 1) * PER_PAGE);
  const withFlags = items.map((i) => ({
    ...i,
    expired: i.status === "available" && i.expiresAt != null && i.expiresAt <= now,
    short: i.status === "available" && i.expiresAt != null && i.expiresAt <= minExpiry,
    daysLeft: i.expiresAt != null ? Math.max(0, Math.floor((i.expiresAt - now) / 86_400_000)) : null,
  }));
  return { canEdit: can(admin, "products:edit"), product, items: withFlags, counts, shortCount, page, pages, total };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "products:edit");
  const productId = Number(params.id);
  const db = getDb();
  const form = await request.formData();
  const intent = form.get("intent");
  const itemId = Number(form.get("itemId"));
  const own = and(eq(schema.stockItems.id, itemId), eq(schema.stockItems.productId, productId));

  if (intent === "add") {
    const defExp = String(form.get("defaultExpiry") ?? "");
    const defaults = { profile: String(form.get("defaultProfile") ?? "").trim() || undefined, expiresAt: defExp ? parseDate(defExp) : null };
    const { items, errors } = parseStockLines(String(form.get("lines") ?? ""), defaults);
    if (errors.length) return data({ error: errors.slice(0, 10).join("\n") }, { status: 400 });
    if (!items.length) return data({ error: "ไม่มีข้อมูลให้เพิ่ม" }, { status: 400 });
    if (items.length > 500) return data({ error: "เพิ่มได้ครั้งละไม่เกิน 500 รายการ" }, { status: 400 });
    const rows = await Promise.all(
      items.map(async (i) => ({ productId, payload: await encryptJson(i.credential), label: maskLabel(i.credential), expiresAt: i.expiresAt })),
    );
    // D1 จำกัดจำนวนตัวแปรต่อ statement → แบ่งเป็นชุด
    for (let i = 0; i < rows.length; i += 10) await db.insert(schema.stockItems).values(rows.slice(i, i + 10));
    await audit(admin, request, { action: "create", entity: "stock", entityId: productId, summary: `เพิ่มสต็อก ${rows.length} รายการ (สินค้า #${productId})`, after: { labels: rows.map((r) => r.label) } });
    // เตือนทันทีถ้าเติมของที่ระบบจะไม่แจก / ไม่มีวันหมดอายุ (แจกลำดับท้ายสุด)
    const [p] = await db.select({ durationDays: schema.products.durationDays }).from(schema.products).where(eq(schema.products.id, productId));
    const minExpiry = Date.now() + (p?.durationDays ?? 0) * 86_400_000;
    const short = rows.filter((r) => r.expiresAt != null && r.expiresAt <= minExpiry).length;
    const noExpiry = rows.filter((r) => r.expiresAt == null).length;
    const notes = [
      short ? `⚠️ ${short} รายการอายุเหลือไม่ถึง ${p?.durationDays} วัน ระบบจะไม่แจกให้ลูกค้า` : "",
      noExpiry ? `${noExpiry} รายการไม่ได้ใส่วันหมดอายุ (จะถูกแจกเป็นลำดับสุดท้าย)` : "",
    ].filter(Boolean);
    return { ok: [`เพิ่มสต็อก ${rows.length} รายการแล้ว`, ...notes].join("\n") };
  }
  if (intent === "reveal") {
    const [row] = await db.select({ payload: schema.stockItems.payload, label: schema.stockItems.label }).from(schema.stockItems).where(own);
    if (row) await audit(admin, request, { action: "reveal", entity: "stock", entityId: itemId, summary: `ดูข้อมูลรหัสในสต็อก #${itemId} ${row.label}` });
    return row ? { credential: await decryptJson<Credential>(row.payload), itemId } : { error: "ไม่พบรายการ" };
  }
  if (intent === "disable") {
    await db.update(schema.stockItems).set({ status: "disabled" }).where(and(own, eq(schema.stockItems.status, "available")));
    await audit(admin, request, { action: "disable", entity: "stock", entityId: itemId, summary: `ปิดใช้งานสต็อก #${itemId}` });
    return { ok: "ปิดใช้งานแล้ว" };
  }
  if (intent === "enable") {
    await db.update(schema.stockItems).set({ status: "available" }).where(and(own, eq(schema.stockItems.status, "disabled")));
    await audit(admin, request, { action: "enable", entity: "stock", entityId: itemId, summary: `เปิดใช้งานสต็อก #${itemId}` });
    return { ok: "เปิดใช้งานแล้ว" };
  }
  if (intent === "delete") {
    await db.delete(schema.stockItems).where(and(own, eq(schema.stockItems.status, "disabled")));
    await audit(admin, request, { action: "delete", entity: "stock", entityId: itemId, summary: `ลบสต็อก #${itemId}` });
    return { ok: "ลบแล้ว" };
  }
  return data({ error: "คำสั่งไม่ถูกต้อง" }, { status: 400 });
}

function Reveal({ itemId }: { itemId: number }) {
  const f = useFetcher<typeof action>();
  const d = f.data && "credential" in f.data ? f.data.credential : null;
  if (d) {
    return (
      <div className="mt-1 rounded-lg bg-slate-50 p-2 font-mono text-xs">
        {d.email}<br />{d.password}{d.profile && <><br />{d.profile}</>}{d.pin && <> · PIN {d.pin}</>}{d.note && <><br />{d.note}</>}
      </div>
    );
  }
  return (
    <f.Form method="post" className="inline">
      <input type="hidden" name="itemId" value={itemId} />
      <button name="intent" value="reveal" className="text-xs text-brand-700 underline">ดูข้อมูล</button>
    </f.Form>
  );
}

export default function Stock({ loaderData, actionData }: Route.ComponentProps) {
  const { product, items, counts, shortCount, canEdit, page, pages, total } = loaderData;
  const [sp] = useSearchParams();
  const nav = useNavigation();
  const adding = nav.state === "submitting" && nav.formData?.get("intent") === "add";
  const ok = actionData && "ok" in actionData ? actionData.ok : null;
  const error = actionData && "error" in actionData ? actionData.error : null;

  return (
    <div className="space-y-4">
      <Link to={`/admin/products/${product.id}`} className="text-sm text-slate-500">← {product.name}</Link>
      <h1 className="text-xl font-bold">สต็อก: {product.name}</h1>
      {sp.get("created") && <Alert kind="success">สร้างสินค้าแล้ว — เพิ่มรหัสสำหรับขายด้านล่าง</Alert>}

      <div className="flex flex-wrap gap-2 text-sm">
        <Link to="?" className={`badge px-3 py-1.5 ${!sp.get("status") ? "bg-brand-600 text-white" : "bg-white border"}`}>
          ทั้งหมด {Object.values(counts).reduce((s, n) => s + n, 0)}
        </Link>
        {Object.entries(STATUS).map(([k, [l]]) => (
          <Link key={k} to={`?status=${k}`} className={`badge px-3 py-1.5 ${sp.get("status") === k ? "bg-brand-600 text-white" : "bg-white border"}`}>
            {l} {counts[k] ?? 0}
          </Link>
        ))}
        {(shortCount > 0 || sp.get("status") === "short") && (
          <Link
            to="?status=short"
            className={`badge px-3 py-1.5 ${sp.get("status") === "short" ? "bg-amber-600 text-white" : "border border-amber-300 bg-amber-50 text-amber-800"}`}
          >
            อายุไม่พอขาย {shortCount}
          </Link>
        )}
      </div>

      {shortCount > 0 && (
        <Alert kind="warn">
          มี <b>{shortCount} ชิ้น</b>ที่{product.durationDays ? `อายุเหลือน้อยกว่า ${product.durationDays} วัน` : "หมดอายุแล้ว"} ระบบจะ<b>ไม่แจก</b>ชิ้นเหล่านี้
          (ลูกค้าต้องได้ใช้ครบตามที่จ่าย) — ย้ายไปขายเป็นสินค้าระยะสั้นกว่า หรือกด “ปิด”
          <br />
          <span className="text-xs">
            ลำดับการแจก: ชิ้นที่หมดอายุเร็วที่สุดก่อน (เฉพาะชิ้นที่อายุพอ) · ชิ้นที่ไม่ได้ใส่วันหมดอายุจะถูกแจกเป็นลำดับสุดท้าย
          </span>
        </Alert>
      )}

      {canEdit && <Form method="post" className="card space-y-3 p-4" key={ok ?? "form"}>
        <h2 className="font-semibold">เพิ่มรหัส (วางได้ทีละหลายบรรทัด)</h2>
        <p className="text-xs text-slate-500">
          1 บรรทัด = 1 ชิ้น · รูปแบบ: <code className="rounded bg-slate-100 px-1">อีเมล | รหัสผ่าน | จอ/โปรไฟล์ | PIN | วันหมดอายุ | หมายเหตุ</code>
          <br />คั่นด้วย | หรือ tab (วางจาก Excel ได้) หรือ , · วันที่ใช้ 2026-12-31 หรือ 31/12/2026 · คอลัมน์ท้ายเว้นได้
        </p>
        <textarea
          name="lines"
          rows={6}
          required
          className="input font-mono text-sm"
          placeholder={"user1@mail.com | pass123 | จอ 1 | 1234 | 2026-12-31\nuser2@mail.com | pass456 | จอ 2"}
        />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">จอ/โปรไฟล์ เริ่มต้น</label>
            <input name="defaultProfile" placeholder={product.screenInfo ?? "เช่น จอ 1"} className="input" />
          </div>
          <div>
            <label className="label">วันหมดอายุ เริ่มต้น</label>
            <input name="defaultExpiry" type="date" className="input" />
          </div>
        </div>
        {error && <Alert kind="error"><span className="whitespace-pre-line">{error}</span></Alert>}
        {ok && <Alert kind="success"><span className="whitespace-pre-line">{ok}</span></Alert>}
        <button name="intent" value="add" className="btn-primary w-full" disabled={adding}>{adding ? "กำลังเพิ่ม…" : "เพิ่มสต็อก"}</button>
      </Form>}

      <ul className="card divide-y divide-slate-100">
        {items.map((i) => {
          const [label, cls] = STATUS[i.status];
          return (
            <li key={i.id} className="flex items-start gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{i.label || `#${i.id}`}</div>
                <div className="text-xs text-slate-500">
                  #{i.id} · หมดอายุ {formatDate(i.expiresAt)}
                  {i.daysLeft != null && i.status === "available" && !i.expired && <> (เหลือ {i.daysLeft} วัน)</>}
                  {i.orderId && <> · <Link to={`/admin/orders/${i.orderId}`} className="text-brand-700">ออเดอร์ #{i.orderId}</Link></>}
                </div>
                {i.expired ? (
                  <div className="mt-1 inline-block rounded-md bg-rose-50 px-2 py-0.5 text-xs text-rose-700">หมดอายุแล้ว — ขายไม่ได้</div>
                ) : i.short ? (
                  <div className="mt-1 inline-block rounded-md bg-amber-50 px-2 py-0.5 text-xs text-amber-800">
                    อายุไม่พอขาย (ต้องเหลืออย่างน้อย {product.durationDays} วัน)
                  </div>
                ) : null}
                {canEdit && <Reveal itemId={i.id} />}
              </div>
              <span className={`badge ${cls}`}>{label}</span>
              {canEdit && <Form method="post" className="flex gap-1">
                <input type="hidden" name="itemId" value={i.id} />
                {i.status === "available" && <button name="intent" value="disable" className="text-xs text-slate-500 underline">ปิด</button>}
                {i.status === "disabled" && (
                  <>
                    <button name="intent" value="enable" className="text-xs text-emerald-700 underline">เปิด</button>
                    <button name="intent" value="delete" className="text-xs text-rose-600 underline">ลบ</button>
                  </>
                )}
              </Form>}
            </li>
          );
        })}
        {!items.length && <li className="p-8 text-center text-slate-500">ยังไม่มีสต็อก</li>}
      </ul>
      {pages > 1 && (
        <>
          <p className="text-center text-xs text-slate-500">
            แสดง {(page - 1) * PER_PAGE + 1}–{(page - 1) * PER_PAGE + items.length} จาก {total} รายการ (ใหม่สุดก่อน)
          </p>
          <Pagination
            page={page}
            pages={pages}
            href={(p) => {
              const n = new URLSearchParams(sp);
              n.set("page", String(p));
              return `?${n}`;
            }}
          />
        </>
      )}
    </div>
  );
}
