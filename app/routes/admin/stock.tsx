import { useEffect, useMemo, useRef, useState } from "react";
import { Link, data, useFetcher, useSearchParams } from "react-router";
import type { Route } from "./+types/stock";
import { and, asc, desc, eq, isNotNull, lte } from "drizzle-orm";
import { getDb, rawDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { can } from "~/lib/permissions";
import { decryptJson, encryptJson } from "~/lib/crypto.server";
import { unsellableSummary, type Credential } from "~/lib/orders.server";
import { analyzeStockLines, maskLabel, parseDate, parseStockLines, type ParsedStock } from "~/lib/stock-parse";
import { Alert, CopyButton, formatDate } from "~/components/ui";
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

type Admin = Awaited<ReturnType<typeof requireAdmin>>;

/** เข้ารหัส + บันทึก + audit แล้วคืนข้อความสรุป (ใช้ร่วมกันทั้งเพิ่มทีละรายการและวางหลายรายการ) */
async function insertStock(admin: Admin, request: Request, productId: number, items: ParsedStock[]) {
  const db = getDb();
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
  return [
    `เพิ่มแล้ว ${rows.length} รายการ`,
    short ? `⚠️ ${short} รายการอายุเหลือไม่ถึง ${p?.durationDays} วัน ระบบจะไม่แจก` : "",
    noExpiry ? `${noExpiry} รายการไม่มีวันหมดอายุ (แจกเป็นลำดับสุดท้าย)` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "products:edit");
  const productId = Number(params.id);
  const db = getDb();
  const form = await request.formData();
  const intent = form.get("intent");
  const itemId = Number(form.get("itemId"));
  const own = and(eq(schema.stockItems.id, itemId), eq(schema.stockItems.productId, productId));
  const str = (k: string) => String(form.get(k) ?? "").trim();

  if (intent === "add") {
    const defExp = str("defaultExpiry");
    const defaults = { profile: str("defaultProfile") || undefined, expiresAt: defExp ? parseDate(defExp) : null };
    const { items, errors, warnings } = parseStockLines(String(form.get("lines") ?? ""), defaults);
    if (errors.length) return data({ error: errors.slice(0, 10).join("\n") }, { status: 400 });
    if (!items.length) return data({ error: "ไม่มีข้อมูลให้เพิ่ม" }, { status: 400 });
    if (items.length > 500) return data({ error: "เพิ่มได้ครั้งละไม่เกิน 500 รายการ" }, { status: 400 });
    // แถวที่น่าสงสัย (ไม่มีรหัสผ่าน / ข้อมูลผิดช่อง / ซ้ำ) ต้องยืนยันก่อน กันบันทึกเศษแถวเข้าไปขาย
    if (warnings.length && form.get("confirm") !== "1") {
      return data({ error: ["มีแถวที่ต้องตรวจ — ติ๊กยืนยันก่อนบันทึก", ...warnings.slice(0, 10)].join("\n") }, { status: 400 });
    }
    return { ok: await insertStock(admin, request, productId, items) };
  }
  if (intent === "addOne") {
    const email = str("acc");
    const password = str("secret");
    if (!email || !password) return data({ error: "กรอกอีเมล/ชื่อผู้ใช้ และรหัสผ่านให้ครบ" }, { status: 400 });
    const exp = str("expiry");
    const expiresAt = exp ? parseDate(exp) : null;
    if (exp && expiresAt == null) return data({ error: "วันหมดอายุไม่ถูกต้อง" }, { status: 400 });
    if (expiresAt != null && expiresAt < Date.now()) return data({ error: "วันหมดอายุผ่านมาแล้ว" }, { status: 400 });
    const credential: Credential = { email, password };
    if (str("profile")) credential.profile = str("profile");
    if (str("pin")) credential.pin = str("pin");
    if (str("note")) credential.note = str("note");
    return { ok: await insertStock(admin, request, productId, [{ credential, expiresAt }]) };
  }
  if (intent === "reveal") {
    const [row] = await db.select({ payload: schema.stockItems.payload, label: schema.stockItems.label }).from(schema.stockItems).where(own);
    if (row) await audit(admin, request, { action: "reveal", entity: "stock", entityId: itemId, summary: `ดูข้อมูลรหัสในสต็อก #${itemId} ${row.label}` });
    return row ? { credential: await decryptJson<Credential>(row.payload), itemId } : { error: "ไม่พบรายการ" };
  }
  if (intent === "disable") {
    await db.update(schema.stockItems).set({ status: "disabled" }).where(and(own, eq(schema.stockItems.status, "available")));
    await audit(admin, request, { action: "disable", entity: "stock", entityId: itemId, summary: `ปิดใช้งานสต็อก #${itemId}` });
    return { ok: "ปิดขายแล้ว" };
  }
  if (intent === "enable") {
    await db.update(schema.stockItems).set({ status: "available" }).where(and(own, eq(schema.stockItems.status, "disabled")));
    await audit(admin, request, { action: "enable", entity: "stock", entityId: itemId, summary: `เปิดใช้งานสต็อก #${itemId}` });
    return { ok: "เปิดขายแล้ว" };
  }
  if (intent === "delete") {
    await db.delete(schema.stockItems).where(and(own, eq(schema.stockItems.status, "disabled")));
    await audit(admin, request, { action: "delete", entity: "stock", entityId: itemId, summary: `ลบสต็อก #${itemId}` });
    return { ok: "ลบแล้ว" };
  }
  return data({ error: "คำสั่งไม่ถูกต้อง" }, { status: 400 });
}

type ActionData = { ok?: string; error?: string } | undefined;
const msg = (d: unknown) => (d ?? {}) as NonNullable<ActionData>;

const SMALL = "btn min-h-9 px-3 text-xs";

/* ---------------- เพิ่มรหัส ---------------- */

function AddPanel({ screenInfo }: { screenInfo: string | null }) {
  const [mode, setMode] = useState<"one" | "bulk">("one");
  return (
    <section className="card p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-semibold">เพิ่มรหัส</h2>
        <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm" role="tablist">
          {(
            [
              ["one", "ทีละรายการ"],
              ["bulk", "วางหลายรายการ"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={mode === k}
              onClick={() => setMode(k)}
              className={`min-h-9 rounded-lg px-3 font-medium transition ${mode === k ? "bg-white text-brand-700 shadow-sm" : "text-slate-500"}`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      {mode === "one" ? <AddOne screenInfo={screenInfo} /> : <AddBulk screenInfo={screenInfo} />}
    </section>
  );
}

/** ช่องกรอกแยกชัดเจน — เหมาะกับมือถือ; เพิ่มเสร็จล้างเฉพาะช่องของบัญชี (จอ/วันหมดอายุคงไว้ เพิ่มชิ้นถัดไปได้ทันที) */
function AddOne({ screenInfo }: { screenInfo: string | null }) {
  const f = useFetcher();
  const form = useRef<HTMLFormElement>(null);
  const { ok, error } = msg(f.data);
  useEffect(() => {
    if (f.state !== "idle" || !ok || !form.current) return;
    for (const n of ["acc", "secret", "pin", "note"]) (form.current.elements.namedItem(n) as HTMLInputElement).value = "";
    (form.current.elements.namedItem("acc") as HTMLInputElement).focus();
  }, [f.state, ok]);
  const off = { autoComplete: "off", autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const;

  return (
    <f.Form method="post" ref={form} className="grid grid-cols-2 gap-3">
      <div className="col-span-2 sm:col-span-1">
        <label className="label" htmlFor="acc">อีเมล / ชื่อผู้ใช้</label>
        <input id="acc" name="acc" required inputMode="email" className="input font-mono" {...off} />
      </div>
      <div className="col-span-2 sm:col-span-1">
        <label className="label" htmlFor="secret">รหัสผ่าน</label>
        <input id="secret" name="secret" required className="input font-mono" {...off} />
      </div>
      <div>
        <label className="label" htmlFor="profile">จอ / โปรไฟล์</label>
        <input id="profile" name="profile" placeholder={screenInfo ?? "เช่น จอ 1"} className="input" {...off} />
      </div>
      <div>
        <label className="label" htmlFor="pin">PIN</label>
        <input id="pin" name="pin" inputMode="numeric" className="input font-mono" {...off} />
      </div>
      <div>
        <label className="label" htmlFor="expiry">วันหมดอายุ</label>
        <input id="expiry" name="expiry" type="date" className="input" />
      </div>
      <div>
        <label className="label" htmlFor="note">หมายเหตุ</label>
        <input id="note" name="note" className="input" {...off} />
      </div>
      {(error || ok) && (
        <div className="col-span-2">
          <Alert kind={error ? "error" : "success"}><span className="whitespace-pre-line">{error ?? ok}</span></Alert>
        </div>
      )}
      <button name="intent" value="addOne" className="btn-primary col-span-2" disabled={f.state !== "idle"}>
        {f.state !== "idle" ? "กำลังเพิ่ม…" : "เพิ่มรายการนี้"}
      </button>
    </f.Form>
  );
}

/** วางจาก Excel / Sheets — แสดงตัวอย่างทีละแถวก่อนบันทึก จะได้เห็นแถวที่แตกหรือข้อมูลไม่ครบ */
function AddBulk({ screenInfo }: { screenInfo: string | null }) {
  const f = useFetcher();
  const { ok, error } = msg(f.data);
  const [text, setText] = useState("");
  const [profile, setProfile] = useState("");
  const [expiry, setExpiry] = useState("");
  const [confirm, setConfirm] = useState(false);
  const rows = useMemo(
    () => analyzeStockLines(text, { profile: profile.trim() || undefined, expiresAt: expiry ? parseDate(expiry) : null }),
    [text, profile, expiry],
  );
  const bad = rows.filter((r) => r.error).length;
  const warn = rows.filter((r) => !r.error && r.warnings.length).length;
  const good = rows.length - bad;
  useEffect(() => {
    if (f.state === "idle" && ok) {
      setText("");
      setConfirm(false);
    }
  }, [f.state, ok]);
  const busy = f.state !== "idle";
  const blocked = !rows.length || bad > 0 || good > 500 || (warn > 0 && !confirm);

  return (
    <f.Form method="post" className="space-y-3">
      <div>
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <label className="label mb-0" htmlFor="lines">1 บรรทัด = 1 รายการ</label>
          <details className="relative text-xs text-slate-500">
            <summary className="cursor-pointer text-brand-700">รูปแบบ</summary>
            <div className="absolute right-0 z-10 mt-1 w-72 space-y-1 rounded-xl border bg-white p-3 shadow-lg">
              <p>เรียงช่อง: อีเมล | รหัสผ่าน | จอ | PIN | วันหมดอายุ | หมายเหตุ</p>
              <p>คั่นด้วย <b>|</b> หรือ tab (วางจาก Excel ได้เลย) หรือ <b>,</b></p>
              <p>วันที่: 2026-12-31 หรือ 31/12/2026 · ช่องท้ายเว้นได้</p>
            </div>
          </details>
        </div>
        {/* wrap=off: แถวยาวเลื่อนซ้าย-ขวาแทนการตัดบรรทัด จะได้ไม่สับสนว่าเป็นคนละรายการ */}
        <textarea
          id="lines"
          name="lines"
          rows={5}
          wrap="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setConfirm(false);
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="input overflow-x-auto font-mono text-sm"
          placeholder={"user1@mail.com | pass123 | จอ 1 | 1234 | 2026-12-31\nuser2@mail.com | pass456"}
        />
      </div>

      <details className="rounded-xl bg-slate-50 px-3 py-2 text-sm" open={!!(profile || expiry)}>
        <summary className="cursor-pointer text-slate-600">ค่าเริ่มต้น (ใช้กับแถวที่ไม่ได้ใส่)</summary>
        <div className="mt-2 grid grid-cols-2 gap-3 pb-1">
          <div>
            <label className="label" htmlFor="defaultProfile">จอ / โปรไฟล์</label>
            <input id="defaultProfile" name="defaultProfile" value={profile} onChange={(e) => setProfile(e.target.value)} placeholder={screenInfo ?? "เช่น จอ 1"} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="defaultExpiry">วันหมดอายุ</label>
            <input id="defaultExpiry" name="defaultExpiry" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} className="input" />
          </div>
        </div>
      </details>

      {rows.length > 0 && (
        <div>
          <div className="mb-2 flex flex-wrap gap-1.5 text-xs">
            <span className="badge bg-emerald-100 text-emerald-800">พร้อมเพิ่ม {good - warn}</span>
            {warn > 0 && <span className="badge bg-amber-100 text-amber-800">ต้องตรวจ {warn}</span>}
            {bad > 0 && <span className="badge bg-rose-100 text-rose-700">ผิด {bad}</span>}
          </div>
          <ol className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border">
            {rows.map((r) => {
              const c = r.credential;
              const tone = r.error ? "bg-rose-50" : r.warnings.length ? "bg-amber-50" : "";
              return (
                <li key={r.line} className={`flex gap-3 px-3 py-2 text-xs ${tone}`}>
                  <span className="w-6 shrink-0 pt-0.5 text-right text-slate-400">{r.line}</span>
                  <div className="min-w-0 flex-1">
                    {c && (
                      <>
                        <div className="truncate font-mono text-sm">{c.email}</div>
                        <div className="flex flex-wrap gap-x-3 text-slate-500">
                          <span>รหัส {c.password ? <span className="font-mono text-slate-700">{c.password}</span> : <b className="text-amber-700">ไม่มี</b>}</span>
                          {c.profile && <span>{c.profile}</span>}
                          {c.pin && <span>PIN {c.pin}</span>}
                          <span>{r.expiresAt ? `หมด ${formatDate(r.expiresAt)}` : "ไม่มีวันหมดอายุ"}</span>
                          {c.note && <span className="truncate">“{c.note}”</span>}
                        </div>
                      </>
                    )}
                    {r.error && <div className="font-medium text-rose-700">✕ {r.error}</div>}
                    {!r.error && r.warnings.map((w) => <div key={w} className="font-medium text-amber-800">⚠ {w}</div>)}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {warn > 0 && bad === 0 && (
        <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <input type="checkbox" name="confirm" value="1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-600" />
          ตรวจแถวที่มี ⚠ แล้ว ข้อมูลถูกต้อง
        </label>
      )}
      {good > 500 && <Alert kind="error">เพิ่มได้ครั้งละไม่เกิน 500 รายการ</Alert>}
      {(error || ok) && <Alert kind={error ? "error" : "success"}><span className="whitespace-pre-line">{error ?? ok}</span></Alert>}

      <button name="intent" value="add" className="btn-primary w-full" disabled={busy || blocked}>
        {busy ? "กำลังเพิ่ม…" : bad > 0 ? `แก้ ${bad} แถวที่ผิดก่อน` : `เพิ่ม ${good || ""} รายการ`}
      </button>
    </f.Form>
  );
}

/* ---------------- รายการสต็อก ---------------- */

type Item = Route.ComponentProps["loaderData"]["items"][number];

function StockItem({ i, durationDays, canEdit }: { i: Item; durationDays: number | null; canEdit: boolean }) {
  const act = useFetcher();
  const reveal = useFetcher();
  const [shown, setShown] = useState(false);
  const cred = reveal.data && typeof reveal.data === "object" && "credential" in reveal.data ? (reveal.data.credential as Credential) : null;
  const [label, cls] = STATUS[i.status];
  const busy = act.state !== "idle";
  const fields = cred
    ? ([
        ["อีเมล", cred.email],
        ["รหัสผ่าน", cred.password],
        ["จอ", cred.profile],
        ["PIN", cred.pin],
        ["หมายเหตุ", cred.note],
      ].filter(([, v]) => v) as [string, string][])
    : [];

  return (
    <li className={`p-3 text-sm transition-opacity ${busy ? "opacity-50" : ""}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{i.label || `#${i.id}`}</div>
          <div className="mt-0.5 text-xs text-slate-500">
            #{i.id} · หมด {formatDate(i.expiresAt)}
            {i.daysLeft != null && i.status === "available" && !i.expired && <> · เหลือ {i.daysLeft} วัน</>}
            {i.orderId && <> · <Link to={`/admin/orders/${i.orderId}`} className="text-brand-700">ออเดอร์ #{i.orderId}</Link></>}
          </div>
        </div>
        <span className={`badge shrink-0 ${cls}`}>{label}</span>
      </div>

      {i.expired ? (
        <div className="mt-1.5 inline-block rounded-md bg-rose-50 px-2 py-0.5 text-xs text-rose-700">หมดอายุแล้ว ขายไม่ได้</div>
      ) : i.short ? (
        <div className="mt-1.5 inline-block rounded-md bg-amber-50 px-2 py-0.5 text-xs text-amber-800">อายุไม่พอขาย (ต้องเหลือ ≥ {durationDays} วัน)</div>
      ) : null}

      {canEdit && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            className={`${SMALL} border border-slate-300 bg-white text-slate-700`}
            disabled={reveal.state !== "idle"}
            onClick={() => {
              if (shown) return setShown(false);
              setShown(true);
              if (!cred) reveal.submit({ intent: "reveal", itemId: i.id }, { method: "post" });
            }}
          >
            {shown ? "ซ่อนรหัส" : reveal.state !== "idle" ? "กำลังโหลด…" : "ดูรหัส"}
          </button>
          <act.Form method="post" className="contents">
            <input type="hidden" name="itemId" value={i.id} />
            {i.status === "available" && (
              <button name="intent" value="disable" disabled={busy} className={`${SMALL} border border-slate-300 bg-white text-slate-700`}>
                ปิดขาย
              </button>
            )}
            {i.status === "disabled" && (
              <>
                <button name="intent" value="enable" disabled={busy} className={`${SMALL} border border-emerald-300 bg-white text-emerald-700`}>
                  เปิดขาย
                </button>
                <button
                  name="intent"
                  value="delete"
                  disabled={busy}
                  className={`${SMALL} border border-rose-200 bg-white text-rose-600`}
                  onClick={(e) => {
                    if (!window.confirm(`ลบ ${i.label || `#${i.id}`} ถาวร?`)) e.preventDefault();
                  }}
                >
                  ลบ
                </button>
              </>
            )}
          </act.Form>
        </div>
      )}

      {shown && cred && (
        <div className="mt-2 space-y-1.5 rounded-xl bg-slate-50 p-2">
          {fields.map(([k, v]) => (
            <div key={k} className="flex items-center gap-2">
              <span className="w-16 shrink-0 text-xs text-slate-500">{k}</span>
              <span className="min-w-0 flex-1 break-all font-mono text-sm">{v}</span>
              <CopyButton value={v} />
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

export default function Stock({ loaderData }: Route.ComponentProps) {
  const { product, items, counts, shortCount, canEdit, page, pages, total } = loaderData;
  const [sp] = useSearchParams();
  const current = sp.get("status") ?? "";
  const chips: [string, string, number][] = [
    ["", "ทั้งหมด", Object.values(counts).reduce((s, n) => s + n, 0)],
    ...Object.entries(STATUS).map(([k, [l]]) => [k, l, counts[k] ?? 0] as [string, string, number]),
  ];
  if (shortCount > 0 || current === "short") chips.push(["short", "อายุไม่พอขาย", shortCount]);

  return (
    <div className="space-y-4">
      <div>
        <Link to={`/admin/products/${product.id}`} className="text-sm text-slate-500">← {product.name}</Link>
        <h1 className="mt-1 text-xl font-bold">สต็อก</h1>
      </div>
      {sp.get("created") && <Alert kind="success">สร้างสินค้าแล้ว เพิ่มรหัสด้านล่างได้เลย</Alert>}

      {shortCount > 0 && current !== "short" && (
        <Link to="?status=short" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <span className="min-w-0 flex-1">
            ⚠️ <b>{shortCount} ชิ้น</b>อายุไม่พอขาย ระบบจะไม่แจก
          </span>
          <span className="shrink-0 font-medium text-amber-700">ดู ›</span>
        </Link>
      )}

      {canEdit && <AddPanel screenInfo={product.screenInfo} />}

      <section>
        <div className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1 text-sm [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
          {chips.map(([k, l, n]) => {
            const active = current === k;
            const short = k === "short";
            return (
              <Link
                key={k || "all"}
                to={k ? `?status=${k}` : "?"}
                preventScrollReset
                className={`shrink-0 rounded-full border px-3 py-1.5 ${
                  active ? (short ? "border-amber-600 bg-amber-600 text-white" : "border-brand-600 bg-brand-600 text-white") : short ? "border-amber-300 bg-amber-50 text-amber-800" : "bg-white text-slate-700"
                }`}
              >
                {l} <span className={active ? "opacity-80" : "text-slate-400"}>{n}</span>
              </Link>
            );
          })}
        </div>
        {current === "short" && (
          <p className="mb-2 text-xs text-slate-500">
            เรียงหมดอายุเร็วสุดก่อน · ปิดขาย หรือย้ายไปขายเป็นสินค้าระยะสั้นกว่า
          </p>
        )}

        <ul className="card divide-y divide-slate-100">
          {items.map((i) => (
            <StockItem key={i.id} i={i} durationDays={product.durationDays} canEdit={canEdit} />
          ))}
          {!items.length && <li className="p-8 text-center text-sm text-slate-500">ไม่มีรายการ</li>}
        </ul>
      </section>

      {pages > 1 && (
        <>
          <p className="text-center text-xs text-slate-500">
            {(page - 1) * PER_PAGE + 1}–{(page - 1) * PER_PAGE + items.length} จาก {total} รายการ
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
