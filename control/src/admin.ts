/** แดชบอร์ดผู้ดูแลระบบ (/admin) — ดู/ตั้งค่าโควตาของทุกร้าน */
import { thaiMonth } from "../../shared/control-api";
import { SHOP_ID_RE, blockedReason } from "./api";
import {
  PLANS,
  createShop,
  getShop,
  hit,
  listShops,
  recentLogs,
  rotateApiKey,
  storageReport,
  topupSlip,
  updateShop,
  usageHistory,
  slipUsage,
  type Shop,
} from "./db";
import type { ControlEnv } from "./env";
import { html, page, type Html } from "./html";
import { clearSessionCookie, isLoggedIn, makeSessionCookie, safeEqual } from "./session";

const MB = 1024 * 1024;
const redirect = (to: string, headers: Record<string, string> = {}) => new Response(null, { status: 303, headers: { Location: to, ...headers } });

export async function handleAdmin(request: Request, env: ControlEnv, path: string): Promise<Response> {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
    return page("ยังไม่ได้ตั้งค่า", html`<div class="card">ตั้ง secret <b>ADMIN_PASSWORD</b> และ <b>SESSION_SECRET</b> ก่อนใช้งานแดชบอร์ด</div>`, 503);
  }
  // กัน CSRF: POST ต้องมาจากหน้าของตัวเอง (cookie เป็น SameSite=Strict อยู่แล้ว — ชั้นที่สอง)
  if (request.method === "POST") {
    const origin = request.headers.get("Origin");
    if (origin && origin !== new URL(request.url).origin) return new Response("Forbidden", { status: 403 });
  }

  if (path === "/admin/login") return login(request, env);
  if (path === "/admin/logout" && request.method === "POST") return redirect("/admin/login", { "Set-Cookie": clearSessionCookie });
  if (!(await isLoggedIn(request, env.SESSION_SECRET))) return redirect("/admin/login");

  if (path === "/admin" || path === "/admin/") return request.method === "POST" ? create(request, env) : overview(env);
  const m = path.match(/^\/admin\/shops\/([a-z0-9-]+)$/);
  if (m) {
    const shop = await getShop(env.CONTROL_DB, m[1]);
    if (!shop) return page("ไม่พบร้าน", html`<div class="card">ไม่พบร้าน ${m[1]}</div>`, 404);
    return request.method === "POST" ? shopAction(request, env, shop) : shopPage(env, shop);
  }
  return page("ไม่พบหน้า", html`<div class="card">ไม่พบหน้านี้</div>`, 404);
}

/* --------------------------------- login --------------------------------- */

async function login(request: Request, env: ControlEnv) {
  let error = "";
  if (request.method === "POST") {
    const ip = request.headers.get("CF-Connecting-IP") ?? "local";
    if (!(await hit(env.CONTROL_DB, `login:${ip}`, 5, 15 * 60_000))) {
      error = "ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาที";
    } else {
      const form = await request.formData();
      if (await safeEqual(String(form.get("password") ?? ""), env.ADMIN_PASSWORD!)) {
        return redirect("/admin", { "Set-Cookie": await makeSessionCookie(env.SESSION_SECRET!) });
      }
      error = "รหัสผ่านไม่ถูกต้อง";
    }
  }
  return page(
    "เข้าสู่ระบบ",
    html`<form method="post" class="card" style="max-width:360px;margin:40px auto;display:grid;gap:12px">
      <h1>เข้าสู่ระบบ</h1>
      ${error ? html`<p class="err">${error}</p>` : ""}
      <label>รหัสผ่าน<input type="password" name="password" required autofocus /></label>
      <button>เข้าสู่ระบบ</button>
    </form>`,
    error ? 401 : 200,
  );
}

/* -------------------------------- helpers -------------------------------- */

const fmtMB = (b: number) => `${(b / MB).toFixed(b < 10 * MB ? 1 : 0)} MB`;
const fmtDate = (ms: number | null) =>
  ms == null ? "—" : new Date(ms).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium" });
const fmtTime = (ms: number | null) =>
  ms == null ? "—" : new Date(ms).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
/** ms → YYYY-MM-DD (เวลาไทย) สำหรับ <input type=date> */
const dateInput = (ms: number | null) => (ms == null ? "" : new Date(ms + 7 * 3600_000).toISOString().slice(0, 10));
/** YYYY-MM-DD → สิ้นวันนั้นตามเวลาไทย */
const parseDate = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T23:59:59+07:00`) : null);

function meter(used: number, limit: number, fmt: (n: number) => string): Html {
  if (!limit) return html`${fmt(used)} <span class="muted">/ ไม่จำกัด</span>`;
  const pct = Math.min(100, (used / limit) * 100);
  return html`${fmt(used)} <span class="muted">/ ${fmt(limit)}</span>
    <div class="bar"><i class="${pct >= 100 ? "full" : pct >= 80 ? "warn" : ""}" style="width:${pct.toFixed(1)}%"></i></div>`;
}

function statusTag(shop: Shop): Html {
  const b = blockedReason(shop);
  if (b === "suspended") return html`<span class="tag bad">ระงับ</span>`;
  if (b === "expired") return html`<span class="tag bad">หมดอายุ</span>`;
  if (shop.expires_at && shop.expires_at - Date.now() < 7 * 86400_000) return html`<span class="tag warn">ใกล้หมดอายุ</span>`;
  return html`<span class="tag">ใช้งาน</span>`;
}

const planOptions = (selected: string) =>
  Object.entries(PLANS).map(
    ([k, p]) => html`<option value="${k}" ${k === selected ? "selected" : ""}>${p.label} (${p.slipQuota || "∞"} สลิป/เดือน, ${p.storageMB || "∞"} MB)</option>`,
  );

function keyNotice(shopId: string, apiKey: string) {
  return html`<section class="card flash">
    <h2>SHOP_API_KEY ของร้าน ${shopId} (แสดงครั้งเดียว — คัดลอกเก็บไว้)</h2>
    <div class="key">${apiKey}</div>
    <p class="muted">ตั้งให้ Worker ของร้าน: <code>npx wrangler secret put SHOP_API_KEY</code> แล้ววาง key นี้ และตั้ง <code>SLIP_PROVIDER=control</code></p>
  </section>`;
}

/* -------------------------------- overview -------------------------------- */

async function overview(env: ControlEnv, notice?: Html, error?: string) {
  const shops = await listShops(env.CONTROL_DB);
  const month = thaiMonth();
  const totalSlips = shops.reduce((n, s) => n + s.slip_used, 0);
  const rows = shops.map((s) => {
    const limit = s.slip_quota_monthly > 0 ? s.slip_quota_monthly + s.slip_extra : 0;
    return html`<tr>
      <td><a href="/admin/shops/${s.id}"><b>${s.name}</b></a><div class="muted">${s.id}${s.domain ? html` · ${s.domain}` : ""}</div></td>
      <td>${PLANS[s.plan]?.label ?? s.plan}</td>
      <td class="num">${meter(s.slip_used, limit, (n) => n.toLocaleString())}</td>
      <td class="num">${meter(s.storage_bytes ?? 0, s.storage_quota_bytes, fmtMB)}<div class="muted">รายงาน ${fmtTime(s.storage_reported_at)}</div></td>
      <td>${fmtDate(s.expires_at)}</td>
      <td>${statusTag(s)}</td>
    </tr>`;
  });
  return page(
    "ภาพรวม",
    html`${notice ?? ""}
    <section class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <h1>ทุกร้าน</h1>
        <span class="muted">เดือน ${month} · เช็คสลิปรวม ${totalSlips.toLocaleString()} ครั้ง · ${shops.length} ร้าน</span>
      </div>
      <div style="overflow-x:auto"><table>
        <thead><tr><th>ร้าน</th><th>แพ็กเกจ</th><th class="num">สลิปเดือนนี้</th><th class="num">พื้นที่</th><th>หมดอายุ</th><th>สถานะ</th></tr></thead>
        <tbody>${rows.length ? rows : html`<tr><td colspan="6" class="muted">ยังไม่มีร้าน</td></tr>`}</tbody>
      </table></div>
    </section>
    <section class="card">
      <h2>เพิ่มร้าน</h2>
      ${error ? html`<p class="err">${error}</p>` : ""}
      <form method="post" class="grid">
        <label>รหัสร้าน (a-z 0-9 -)<input name="id" required pattern="[a-z0-9][a-z0-9-]{2,31}" placeholder="shop-a" /></label>
        <label>ชื่อร้าน<input name="name" required /></label>
        <label>โดเมน<input name="domain" placeholder="shop-a.com" /></label>
        <label>แพ็กเกจ<select name="plan">${planOptions("basic")}</select></label>
        <label>หมดอายุ (เว้นว่าง = ไม่หมด)<input type="date" name="expires" /></label>
        <button>เพิ่มร้าน + สร้าง API key</button>
      </form>
    </section>`,
    error ? 400 : 200,
  );
}

async function create(request: Request, env: ControlEnv) {
  const f = await request.formData();
  const id = String(f.get("id") ?? "").trim();
  const name = String(f.get("name") ?? "").trim();
  const plan = String(f.get("plan") ?? "basic");
  if (!SHOP_ID_RE.test(id) || !name || !PLANS[plan]) return overview(env, undefined, "กรอกรหัสร้าน (a-z, 0-9, -) และชื่อร้านให้ถูกต้อง");
  if (await getShop(env.CONTROL_DB, id)) return overview(env, undefined, `มีร้านรหัส ${id} อยู่แล้ว`);
  const apiKey = await createShop(env.CONTROL_DB, {
    id,
    name,
    domain: String(f.get("domain") ?? "").trim(),
    plan,
    slipQuota: PLANS[plan].slipQuota,
    storageBytes: PLANS[plan].storageMB * MB,
    expiresAt: parseDate(String(f.get("expires") ?? "")),
  });
  return overview(env, keyNotice(id, apiKey));
}

/* --------------------------------- ร้าน --------------------------------- */

async function shopPage(env: ControlEnv, shop: Shop, notice?: Html) {
  const db = env.CONTROL_DB;
  const [usage, storage, history, logs] = await Promise.all([
    slipUsage(db, shop),
    storageReport(db, shop.id),
    usageHistory(db, shop.id),
    recentLogs(db, shop.id),
  ]);
  const KIND: Record<string, string> = { slip: "อ่านสลิปได้", bad: "สลิปผิด", error: "ตรวจไม่ได้", mock: "ทดสอบ", quota_exceeded: "โควตาหมด" };
  return page(
    shop.name,
    html`${notice ?? ""}
    <section class="card">
      <div class="row" style="justify-content:space-between"><h1>${shop.name} <span class="muted">${shop.id}</span></h1>${statusTag(shop)}</div>
      <div class="row" style="gap:32px;margin-top:12px">
        <div style="min-width:220px"><div class="muted">สลิปเดือนนี้</div>${meter(usage.used, usage.limit, (n) => n.toLocaleString())}</div>
        <div style="min-width:220px"><div class="muted">พื้นที่ (รายงาน ${fmtTime(storage?.reported_at ?? null)})</div>${meter(storage?.bytes ?? 0, shop.storage_quota_bytes, fmtMB)}
          <div class="muted">${(storage?.object_count ?? 0).toLocaleString()} ไฟล์</div></div>
      </div>
    </section>

    <section class="card">
      <h2>ตั้งค่าแพ็กเกจ</h2>
      <form method="post" class="grid">
        <input type="hidden" name="intent" value="update" />
        <label>ชื่อร้าน<input name="name" value="${shop.name}" required /></label>
        <label>โดเมน<input name="domain" value="${shop.domain}" /></label>
        <label>แพ็กเกจ (ชื่อ)<select name="plan">${planOptions(shop.plan)}</select></label>
        <label>โควตาสลิป/เดือน (0 = ไม่จำกัด)<input type="number" min="0" name="slipQuota" value="${shop.slip_quota_monthly}" /></label>
        <label>พื้นที่ MB (0 = ไม่จำกัด)<input type="number" min="0" name="storageMB" value="${Math.round(shop.storage_quota_bytes / MB)}" /></label>
        <label>หมดอายุ<input type="date" name="expires" value="${dateInput(shop.expires_at)}" /></label>
        <label>สถานะ<select name="status">
          <option value="active" ${shop.status === "active" ? "selected" : ""}>ใช้งาน</option>
          <option value="suspended" ${shop.status === "suspended" ? "selected" : ""}>ระงับ</option>
        </select></label>
        <label style="grid-column:1/-1">โน้ต<textarea name="note" rows="2">${shop.note}</textarea></label>
        <button>บันทึก</button>
      </form>
    </section>

    <section class="card">
      <h2>เติมโควตาสลิป (เฉพาะเดือนนี้)</h2>
      <form method="post" class="row">
        <input type="hidden" name="intent" value="topup" />
        <label>จำนวนครั้ง<input type="number" name="amount" min="1" max="100000" required /></label>
        <button>เติม</button>
      </form>
    </section>

    <section class="card">
      <h2>ยอดรายเดือน</h2>
      <table><thead><tr><th>เดือน</th><th class="num">ใช้</th><th class="num">เติมพิเศษ</th></tr></thead>
      <tbody>${history.map((h) => html`<tr><td>${h.month}</td><td class="num">${h.used.toLocaleString()}</td><td class="num">${h.extra || ""}</td></tr>`)}</tbody></table>
    </section>

    <section class="card">
      <h2>ประวัติเช็คสลิปล่าสุด</h2>
      <div style="overflow-x:auto"><table><thead><tr><th>เวลา</th><th>ผล</th><th>นับโควตา</th><th>transRef / เหตุผล</th></tr></thead>
      <tbody>${logs.length
        ? logs.map((l) => html`<tr><td>${fmtTime(l.ts)}</td><td>${KIND[l.kind] ?? l.kind}</td><td>${l.billed ? "✓" : "—"}</td><td class="muted">${l.trans_ref ?? l.reason ?? ""}</td></tr>`)
        : html`<tr><td colspan="4" class="muted">ยังไม่มี</td></tr>`}</tbody></table></div>
    </section>

    <section class="card">
      <h2>API key</h2>
      <p class="muted">สร้างใหม่เมื่อ key หลุด — key เดิมใช้ไม่ได้ทันที ต้องตั้ง SHOP_API_KEY ให้ร้านใหม่</p>
      <form method="post"><input type="hidden" name="intent" value="rotate" /><button class="danger">สร้าง key ใหม่</button></form>
    </section>`,
  );
}

async function shopAction(request: Request, env: ControlEnv, shop: Shop) {
  const db = env.CONTROL_DB;
  const f = await request.formData();
  const intent = f.get("intent");
  const int = (k: string) => Math.max(0, Math.trunc(Number(f.get(k)) || 0));

  if (intent === "update") {
    const plan = String(f.get("plan") ?? shop.plan);
    await updateShop(db, shop.id, {
      name: String(f.get("name") ?? "").trim() || shop.name,
      domain: String(f.get("domain") ?? "").trim(),
      plan: PLANS[plan] ? plan : shop.plan,
      slip_quota_monthly: int("slipQuota"),
      storage_quota_bytes: int("storageMB") * MB,
      expires_at: parseDate(String(f.get("expires") ?? "")),
      status: f.get("status") === "suspended" ? "suspended" : "active",
      note: String(f.get("note") ?? "").slice(0, 2000),
    });
    return redirect(`/admin/shops/${shop.id}`);
  }
  if (intent === "topup") {
    const amount = Math.min(100_000, int("amount"));
    if (amount > 0) await topupSlip(db, shop.id, amount);
    return redirect(`/admin/shops/${shop.id}`);
  }
  if (intent === "rotate") {
    const apiKey = await rotateApiKey(db, shop.id);
    return shopPage(env, shop, keyNotice(shop.id, apiKey));
  }
  return redirect(`/admin/shops/${shop.id}`);
}
