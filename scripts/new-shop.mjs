#!/usr/bin/env node
/**
 * เพิ่มร้านใหม่ในคำสั่งเดียว — ดูรายละเอียดใน shops/README.md
 *
 *   CLOUDFLARE_API_TOKEN=<token ของบัญชีร้าน> \
 *   CONTROL_URL=https://control.example.com CONTROL_ADMIN_TOKEN=<ADMIN_API_TOKEN ของตัวกลาง> \
 *   node scripts/new-shop.mjs --id shop-b --name "ร้าน B" --account <account id ของร้าน> \
 *        [--domain shop-b.com] [--plan basic|pro|unlimited] [--dry-run]
 *
 * ขั้นตอน: สร้าง D1 + R2 ในบัญชีร้าน → เขียน shops/<id>/wrangler.jsonc → ลงทะเบียนกับตัวกลาง (ได้ SHOP_API_KEY)
 *          → migrate ฐานข้อมูล → build + deploy → ตั้ง secret (SHOP_API_KEY, SESSION_SECRET, ENCRYPTION_KEY)
 * --dry-run = แสดง config ที่จะสร้างและคำสั่งที่จะรัน โดยไม่ทำอะไรจริง
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const { values: a } = parseArgs({
  options: {
    id: { type: "string" },
    name: { type: "string" },
    account: { type: "string" },
    domain: { type: "string", default: "" },
    plan: { type: "string", default: "basic" },
    "dry-run": { type: "boolean", default: false },
  },
});
const dry = a["dry-run"];
const die = (msg) => {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
};

/* ------------------------------ ตรวจ input ------------------------------ */

if (!a.id || !/^[a-z0-9][a-z0-9-]{2,31}$/.test(a.id)) die("--id ต้องเป็น a-z, 0-9, - (3–32 ตัว) เช่น shop-b");
if (!a.name) die("ต้องมี --name");
if (!a.account || !/^[0-9a-f]{32}$/.test(a.account)) die("--account ต้องเป็น Account ID ของบัญชี Cloudflare ร้าน (32 ตัวอักษร ดูได้ที่หน้า Overview ของ dashboard)");
if (!["basic", "pro", "unlimited"].includes(a.plan)) die("--plan ต้องเป็น basic, pro หรือ unlimited");
const CONTROL_URL = process.env.CONTROL_URL?.replace(/\/$/, "");
const CONTROL_ADMIN_TOKEN = process.env.CONTROL_ADMIN_TOKEN;
if (!dry) {
  if (!process.env.CLOUDFLARE_API_TOKEN)
    console.log("ℹ ไม่ได้ตั้ง CLOUDFLARE_API_TOKEN — ใช้บัญชีที่ npx wrangler login ไว้ (ต้องเป็นบัญชีเดียวกับ --account)");
  if (!CONTROL_URL || !CONTROL_ADMIN_TOKEN) die("ตั้ง CONTROL_URL และ CONTROL_ADMIN_TOKEN (= ADMIN_API_TOKEN ของตัวกลาง)");
}
const shopDir = resolve(ROOT, "shops", a.id);
const configPath = resolve(shopDir, "wrangler.jsonc");
if (existsSync(configPath)) die(`มี shops/${a.id}/wrangler.jsonc อยู่แล้ว`);

/* ------------------------------ helpers ------------------------------ */

const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: a.account };
function run(cmd, args, opts = {}) {
  const shown = `${cmd} ${args.join(" ")}`;
  console.log(`\n$ ${opts.env?.SHOP ? `SHOP=${opts.env.SHOP} ` : ""}${shown}`);
  if (dry) return "";
  try {
    // แสดงผลตรงๆ (เห็นคำถาม y/n ของ wrangler) — ดักไว้เฉพาะคำสั่งที่ต้องอ่านผล (capture) หรือส่ง input
    const pipeOut = opts.capture || opts.input !== undefined;
    return execFileSync(cmd, args, { cwd: ROOT, env: { ...env, ...opts.env }, encoding: "utf8", input: opts.input, stdio: [opts.input !== undefined ? "pipe" : "inherit", pipeOut ? "pipe" : "inherit", "inherit"] }) ?? "";
  } catch (e) {
    die(`คำสั่งล้มเหลว: ${shown}\n${e.stdout ?? ""}`);
  }
}
const wrangler = (args, opts) => run("npx", ["wrangler", ...args], opts);

/* --------------------------- 1) D1 + R2 ของร้าน --------------------------- */

const dbName = a.id;
const bucket = a.id;
// สร้างจากโฟลเดอร์ว่าง: ไม่ให้ wrangler อ่าน/แก้ wrangler.jsonc ของร้านหลัก (ซึ่งล็อกไว้กับบัญชีเดิม)
const bare = dry ? "<tmp>" : mkdtempSync(join(tmpdir(), "new-shop-"));
const out = wrangler(["d1", "create", dbName, "--cwd", bare, "--no-update-config"], { capture: true });
const dbId = dry ? "<database_id>" : out.match(/"database_id":\s*"([0-9a-f-]{36})"/)?.[1] ?? out.match(/database_id\s*=\s*"([0-9a-f-]{36})"/)?.[1];
if (!dbId) die(`อ่าน database_id จากผลของ wrangler d1 create ไม่ได้:\n${out}`);
wrangler(["r2", "bucket", "create", bucket, "--cwd", bare, "--no-update-config"]);
if (!dry) rmSync(bare, { recursive: true, force: true });

/* --------------------------- 2) config ของร้าน --------------------------- */

const rootCfg = readFileSync(resolve(ROOT, "wrangler.jsonc"), "utf8");
const compatDate = rootCfg.match(/"compatibility_date":\s*"([^"]+)"/)?.[1] ?? "2026-12-01";
const cfg = {
  $schema: "../../node_modules/wrangler/config-schema.json",
  name: a.id,
  account_id: a.account,
  compatibility_date: compatDate,
  compatibility_flags: ["nodejs_compat"],
  main: "../../workers/app.ts",
  observability: { enabled: true },
  upload_source_maps: true,
  triggers: { crons: ["*/5 * * * *"] },
  vars: { SLIP_PROVIDER: "control", CONTROL_URL: CONTROL_URL ?? "<CONTROL_URL>", TURNSTILE_SITE_KEY: "" },
  d1_databases: [{ binding: "DB", database_name: dbName, database_id: dbId, migrations_dir: "../../migrations" }],
  r2_buckets: [{ binding: "BUCKET", bucket_name: bucket }],
  ...(a.domain ? { routes: [{ pattern: a.domain, custom_domain: true }] } : { workers_dev: true }),
};
const text =
  `// ร้าน ${a.name} — สร้างโดย scripts/new-shop.mjs\n` +
  `// deploy: SHOP=${a.id} npm run build && npx wrangler deploy  (CI ทำให้อัตโนมัติ ดู shops/README.md)\n` +
  JSON.stringify(cfg, null, "\t") +
  "\n";
console.log(`\n--- shops/${a.id}/wrangler.jsonc ---\n${text}`);
if (!dry) {
  mkdirSync(shopDir, { recursive: true });
  writeFileSync(configPath, text);
}

/* --------------------------- 3) ลงทะเบียนกับตัวกลาง --------------------------- */

let apiKey = "<SHOP_API_KEY>";
console.log(`\n→ ลงทะเบียน ${a.id} ที่ ${CONTROL_URL ?? "<CONTROL_URL>"}/api/admin/shops`);
if (!dry) {
  const res = await fetch(`${CONTROL_URL}/api/admin/shops`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CONTROL_ADMIN_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ id: a.id, name: a.name, domain: a.domain, plan: a.plan }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.apiKey) {
    rmSync(shopDir, { recursive: true, force: true });
    die(`ลงทะเบียนกับตัวกลางไม่สำเร็จ (${res.status}): ${body.message ?? JSON.stringify(body)}\n  D1 "${dbName}" และ R2 "${bucket}" ถูกสร้างแล้ว — ลบเองในบัญชีร้าน หรือแก้ปัญหาแล้วรันใหม่หลังลบ`);
  }
  apiKey = body.apiKey;
}

/* --------------------------- 4) migrate + deploy + secret --------------------------- */

const cfgArg = ["-c", `shops/${a.id}/wrangler.jsonc`];
wrangler(["d1", "migrations", "apply", "DB", "--remote", ...cfgArg]);
run("npm", ["run", "build"], { env: { SHOP: a.id } });
wrangler(["deploy"]); // ใช้ config ที่ build สร้างให้ (ชี้ไป shops/<id>/wrangler.jsonc)

const secrets = {
  SHOP_API_KEY: apiKey,
  SESSION_SECRET: randomBytes(32).toString("base64url"),
  ENCRYPTION_KEY: randomBytes(32).toString("base64"),
};
for (const [k, v] of Object.entries(secrets)) wrangler(["secret", "put", k, ...cfgArg], { input: v });

/* ------------------------------ สรุป ------------------------------ */

const tokenSecret = `CF_TOKEN_${a.id.toUpperCase().replace(/-/g, "_")}`;
console.log(`
✓ ${dry ? "(dry-run) " : ""}เพิ่มร้าน ${a.name} (${a.id}) เรียบร้อย

ขั้นต่อไป:
  1. commit โฟลเดอร์ shops/${a.id}/ — CI จะ deploy ร้านนี้ทุกครั้งที่ push main
  2. ร้านอยู่บัญชีระบบหลายร้าน: ไม่ต้องทำอะไร (CI ใช้ secret CF_TOKEN_SHOPS)
     ร้านอยู่บัญชีของลูกค้า: GitHub → Settings → Secrets → Actions → เพิ่ม ${tokenSecret} = API token ของลูกค้า
  3. เปิด ${a.domain ? `https://${a.domain}` : "URL workers.dev ที่ wrangler แสดงด้านบน"}/admin/setup เพื่อสร้างบัญชีแอดมินร้าน
  4. (ไม่บังคับ) ตั้ง secret อื่นด้วย npx wrangler secret put <NAME> -c shops/${a.id}/wrangler.jsonc
     TURNSTILE_SECRET_KEY, GOOGLE_CLIENT_ID/SECRET, RESEND_API_KEY, TELEGRAM_BOT_TOKEN ... (ดู .dev.vars.example)
  5. ปรับหน้าตา: เพิ่ม shops/${a.id}/theme.css หรือ home.tsx (ดูตัวอย่างใน shops/_example/)
`);
