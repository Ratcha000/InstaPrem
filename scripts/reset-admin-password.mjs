#!/usr/bin/env node
/**
 * ตั้งรหัสผ่านใหม่ให้บัญชีหลังบ้าน (ใช้เมื่อลืมรหัส)
 *
 *   node scripts/reset-admin-password.mjs            → ฐานข้อมูลบน Cloudflare (production)
 *   node scripts/reset-admin-password.mjs --local    → ฐานข้อมูลในเครื่อง (npm run dev)
 *   node scripts/reset-admin-password.mjs --env preview
 *
 * รหัสผ่านพิมพ์แบบซ่อน และถูกแปลงเป็น hash (PBKDF2 รูปแบบเดียวกับ app/lib/crypto.server.ts) ในเครื่องนี้
 * ก่อนส่งขึ้นฐานข้อมูล — รหัสจริงไม่ถูกส่งไปไหน
 * ต้อง login wrangler กับบัญชี Cloudflare ที่เป็นเจ้าของ Worker ก่อน
 */
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import readline from "node:readline";

const args = process.argv.slice(2);
const local = args.includes("--local");
const envIdx = args.indexOf("--env");
const envName = envIdx >= 0 ? args[envIdx + 1] : "";
const target = ["d1", "execute", "DB", local ? "--local" : "--remote", `--env=${envName}`];
const where = local ? "ในเครื่อง" : envName ? `Cloudflare (${envName})` : "Cloudflare (production)";

function d1(sql, json = false) {
  const r = spawnSync("npx", ["wrangler", ...target, "--command", sql, ...(json ? ["--json"] : [])], {
    encoding: "utf8",
    stdio: json ? ["inherit", "pipe", "inherit"] : "inherit",
  });
  if (r.status !== 0) {
    console.error("\nคำสั่งฐานข้อมูลล้มเหลว — เช็กว่า login wrangler ถูกบัญชี (npx wrangler whoami)");
    process.exit(1);
  }
  return json ? JSON.parse(r.stdout)[0].results : null;
}

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(s);
        else rl.output.write(s.includes("\n") || s.includes("\r") ? "\n" : "*");
      };
    }
    rl.question(question, (a) => {
      rl.close();
      resolve(a.trim());
    });
  });
}

function hashPassword(password) {
  const iter = 100_000;
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, iter, 32, "sha256");
  return `pbkdf2$${iter}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

console.log(`\nตั้งรหัสผ่านหลังบ้านใหม่ — ฐานข้อมูล: ${where}\n`);
const admins = d1("SELECT email, role, is_active FROM admins ORDER BY id", true);
if (!admins.length) {
  console.log("ยังไม่มีบัญชีหลังบ้าน → เปิด /admin/setup เพื่อสร้างบัญชี Master ได้เลย");
  process.exit(0);
}
console.log("บัญชีที่มี:");
for (const a of admins) console.log(`  - ${a.email} (${a.role}${a.is_active ? "" : ", ระงับอยู่"})`);

const email = (await ask("\nอีเมลบัญชีที่จะตั้งรหัสใหม่: ")).toLowerCase();
if (!admins.some((a) => a.email.toLowerCase() === email)) {
  console.error("ไม่พบอีเมลนี้ในรายการด้านบน");
  process.exit(1);
}
const pw = await ask("รหัสผ่านใหม่ (อย่างน้อย 10 ตัว): ", true);
if (pw.length < 10) {
  console.error("รหัสผ่านสั้นเกินไป");
  process.exit(1);
}
const pw2 = await ask("พิมพ์รหัสผ่านอีกครั้ง: ", true);
if (pw !== pw2) {
  console.error("รหัสผ่านสองครั้งไม่ตรงกัน");
  process.exit(1);
}

const safeEmail = email.replace(/'/g, "''");
const hash = hashPassword(pw);
// ตั้งรหัสใหม่ + ออกจากระบบทุกเครื่อง + ล้างตัวนับ login ผิด (กันโดนล็อก)
d1(
  `UPDATE admins SET password_hash='${hash}', is_active=1 WHERE lower(email)='${safeEmail}';` +
    ` DELETE FROM admin_sessions WHERE admin_id IN (SELECT id FROM admins WHERE lower(email)='${safeEmail}');` +
    ` DELETE FROM rate_limits WHERE key LIKE 'admin-login:%';`,
);
console.log(`\nเสร็จแล้ว — เข้า /admin/login ด้วย ${email} และรหัสใหม่ได้เลย`);
