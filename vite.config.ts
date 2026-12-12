import { reactRouter } from "@react-router/dev/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { SHOP_UI } from "./app/lib/shop-ui-names";

/**
 * หลายร้าน — ดู shops/README.md
 * - build:  SHOP=<รหัสร้าน> npm run build  → ใช้ shops/<รหัสร้าน>/wrangler.jsonc (บัญชี/D1/R2/โดเมนของร้าน) + หน้าตาของร้าน
 * - ดูในเครื่อง: npm run shop <รหัสร้าน>     → หน้าตาของร้าน แต่ใช้ wrangler.jsonc + ข้อมูลในเครื่องของคุณ
 * ไม่ตั้ง SHOP = เหมือนเดิมทุกอย่าง
 */
const SHOP = process.env.SHOP?.trim() || "";
const shopDir = SHOP ? resolve(__dirname, "shops", SHOP) : "";

const LOGO_EXT = ["svg", "png", "webp", "jpg", "jpeg"];

function shopFile(name: string) {
  const f = shopDir && resolve(shopDir, name);
  return f && existsSync(f) ? f : null;
}

/**
 * ไฟล์ .tsx ระดับบนของโฟลเดอร์ร้านต้องเป็นชื่อใน SHOP_UI (กันพิมพ์ชื่อผิดแล้วหน้าตาไม่เปลี่ยนแบบเงียบๆ)
 * คอมโพเนนต์ช่วยของร้านให้วางใน shops/<SHOP>/components/
 */
function shopUIFiles() {
  if (!shopDir) return {};
  const found: Record<string, string> = {};
  for (const f of readdirSync(shopDir)) {
    if (!f.endsWith(".tsx")) continue;
    const name = f.slice(0, -4);
    if (!(name in SHOP_UI)) {
      throw new Error(`ไม่รู้จักไฟล์ shops/${SHOP}/${f}\nชื่อที่ใช้ได้: ${Object.keys(SHOP_UI).join(", ")}\n(คอมโพเนนต์ช่วยให้วางใน shops/${SHOP}/components/)`);
    }
    found[name] = resolve(shopDir, f);
  }
  return found;
}

/** virtual module ให้แอปดึงไฟล์เฉพาะร้าน */
function shopOverlay(): Plugin {
  const modules: Record<string, () => string> = {
    "virtual:shop-ui": () => {
      const files = Object.entries(shopUIFiles());
      return (
        files.map(([, f], i) => `import C${i} from ${JSON.stringify(f)};`).join("\n") +
        `\nexport default { ${files.map(([n], i) => `${JSON.stringify(n)}: C${i}`).join(", ")} };`
      );
    },
    "virtual:shop-theme": () => {
      const f = shopFile("theme.css");
      return f ? `import ${JSON.stringify(f)};` : "";
    },
    "virtual:shop-logo": () => {
      const f = LOGO_EXT.map((e) => shopFile(`logo.${e}`)).find(Boolean);
      return f ? `export { default } from ${JSON.stringify(`${f}?url`)};` : "export default null;";
    },
  };
  return {
    name: "shop-overlay",
    resolveId: (id) => (id in modules ? `\0${id}` : undefined),
    load: (id) => (id.startsWith("\0") && id.slice(1) in modules ? modules[id.slice(1)]() : undefined),
  };
}

export default defineConfig(({ command }) => {
  const build = command === "build";
  if (SHOP) {
    // ตอนดูในเครื่องเปิด shops/_example ได้ ตอน build ต้องเป็นร้านจริง (มี wrangler.jsonc)
    if (!/^[a-z0-9_][a-z0-9_-]{2,31}$/.test(SHOP) || !existsSync(shopDir)) throw new Error(`ไม่พบร้าน shops/${SHOP}/`);
    // SHOP_CHECK_ONLY = build เพื่อตรวจโค้ดอย่างเดียว (npm run shop:check) — ใช้ config หลัก ห้าม deploy ผลนี้
    if (build && !shopFile("wrangler.jsonc") && !process.env.SHOP_CHECK_ONLY) throw new Error(`ไม่พบ shops/${SHOP}/wrangler.jsonc`);
  }
  if (SHOP) shopUIFiles(); // ชื่อไฟล์ผิด → แจ้งตั้งแต่เริ่ม
  const shopConfig = SHOP && build && shopFile("wrangler.jsonc");
  return {
    plugins: [
      shopOverlay(),
      cloudflare({
        viteEnvironment: { name: "ssr" },
        // build ร้าน → config ของร้าน / dev → config หลัก (ใช้ D1 + .dev.vars ในเครื่องของคุณ)
        ...(shopConfig ? { configPath: shopConfig } : {}),
      }),
      tailwindcss(),
      reactRouter(),
    ],
    resolve: {
      tsconfigPaths: true,
    },
  };
});
