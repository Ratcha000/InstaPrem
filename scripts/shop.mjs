#!/usr/bin/env node
/**
 * ดู/ตรวจหน้าตาของแต่ละร้าน (shops/<รหัสร้าน>/)
 *
 *   npm run shop                 รายชื่อร้าน + แต่ละร้านปรับอะไรไว้บ้าง
 *   npm run shop <รหัสร้าน>       เปิดดูหน้าตาร้านนั้นในเครื่อง (ใช้ข้อมูล/บัญชีทดสอบในเครื่องของคุณ)
 *   npm run shop _example        ดูตัวอย่าง
 *   npm run shop:check           build ทุกร้าน (เหมือน CI) — เช็คว่าไฟล์ของร้านไหนพัง
 *   npm run shop:check <รหัสร้าน> build ร้านเดียว
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SHOPS = resolve(ROOT, "shops");
const args = process.argv.slice(2);
const check = args[0] === "--check";
const id = check ? args[1] : args[0];

const has = (shop, f) => existsSync(resolve(SHOPS, shop, f));
const logoOf = (shop) => ["svg", "png", "webp", "jpg", "jpeg"].map((e) => `logo.${e}`).find((f) => has(shop, f));
const allShops = () =>
  existsSync(SHOPS)
    ? readdirSync(SHOPS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    : [];
const realShops = () => allShops().filter((s) => !s.startsWith("_") && has(s, "wrangler.jsonc"));

function describe(shop) {
  const parts = [];
  if (has(shop, "theme.css")) parts.push("สี");
  if (logoOf(shop)) parts.push("โลโก้");
  const ui = readdirSync(resolve(SHOPS, shop)).filter((f) => f.endsWith(".tsx")).map((f) => f.slice(0, -4)).sort();
  parts.push(...ui);
  return parts.length ? parts.join(", ") : "หน้าตาปกติ";
}

function run(cmd, cmdArgs, env) {
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
  return r.status ?? 1;
}

/* ------------------------------ รายชื่อร้าน ------------------------------ */
if (!id && !check) {
  const shops = allShops();
  if (!shops.length) {
    console.log("ยังไม่มีร้านใน shops/");
    process.exit(0);
  }
  console.log("\nร้านใน shops/\n");
  for (const s of shops) {
    const tag = s.startsWith("_") ? " (ตัวอย่าง)" : has(s, "wrangler.jsonc") ? "" : " (ยังไม่มี wrangler.jsonc)";
    console.log(`  ${s.padEnd(20)} ${describe(s)}${tag}`);
  }
  console.log("\nเปิดดู:  npm run shop <รหัสร้าน>\nตรวจ:    npm run shop:check");
  console.log("ชื่อไฟล์ที่ปรับได้: ดู app/lib/shop-ui-names.ts หรือ shops/README.md\n");
  process.exit(0);
}

/* ------------------------------ build ตรวจ ------------------------------ */
if (check) {
  const targets = id ? [id] : realShops();
  if (!targets.length) {
    console.log("ยังไม่มีร้านที่ต้องตรวจ (ร้านต้องมี shops/<รหัสร้าน>/wrangler.jsonc)");
    process.exit(0);
  }
  const failed = [];
  for (const s of targets) {
    console.log(`\n━━━ build ${s} (${describe(s)}) ━━━`);
    if (run("npx", ["react-router", "build"], { SHOP: s, SHOP_CHECK_ONLY: "1" }) !== 0) failed.push(s);
  }
  // คืน build/ ให้เป็นของร้านหลัก จะได้ไม่ deploy ผิดร้านด้วยมือ
  console.log("\n━━━ build ร้านหลัก (คืนสภาพ build/) ━━━");
  run("npx", ["react-router", "build"], { SHOP: "" });
  console.log(failed.length ? `\n✗ พัง: ${failed.join(", ")}\n` : `\n✓ ผ่านทุกร้าน (${targets.length})\n`);
  process.exit(failed.length ? 1 : 0);
}

/* ------------------------------ เปิดดู ------------------------------ */
if (!existsSync(resolve(SHOPS, id))) {
  console.error(`\n✗ ไม่พบ shops/${id}/ — ดูรายชื่อด้วย npm run shop\n`);
  process.exit(1);
}
console.log(`\n▶ เปิดดูร้าน ${id} (${describe(id)})`);
console.log("  ใช้ข้อมูลสินค้า/บัญชีในเครื่องของคุณ — แก้ไฟล์ใน shops/" + id + "/ แล้วหน้าเว็บอัปเดตเอง");
console.log("  เปลี่ยนชื่อร้าน/ช่องทางติดต่อ: หลังบ้าน → ตั้งค่าร้าน\n");
process.exit(run("npx", ["react-router", "dev"], { SHOP: id }));
