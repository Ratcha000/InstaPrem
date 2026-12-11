import { reactRouter } from "@react-router/dev/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

/**
 * build แยกร้าน: SHOP=<รหัสร้าน> npm run build
 * - ใช้ shops/<รหัสร้าน>/wrangler.jsonc แทน wrangler.jsonc (บัญชี Cloudflare, D1, R2, โดเมนของร้านนั้น)
 * - ใส่ theme.css / home.tsx ของร้านนั้น (ถ้ามี) — ดู shops/README.md
 * ไม่ตั้ง SHOP = ใช้ wrangler.jsonc และหน้าตาปกติ (เหมือนเดิม)
 */
const SHOP = process.env.SHOP?.trim() || "";
if (SHOP && !/^[a-z0-9][a-z0-9-]{2,31}$/.test(SHOP)) throw new Error(`SHOP ไม่ถูกต้อง: ${SHOP}`);
const shopDir = SHOP ? resolve(__dirname, "shops", SHOP) : "";
if (SHOP && !existsSync(resolve(shopDir, "wrangler.jsonc"))) throw new Error(`ไม่พบ shops/${SHOP}/wrangler.jsonc`);

/** virtual module ให้แอปดึงไฟล์เฉพาะร้าน (ไม่มีไฟล์ = ใช้ค่าปกติ) */
function shopOverlay(): Plugin {
  const file = (name: string) => (shopDir && existsSync(resolve(shopDir, name)) ? resolve(shopDir, name) : null);
  const modules: Record<string, () => string> = {
    "virtual:shop-home": () => {
      const f = file("home.tsx");
      return f ? `export { default } from ${JSON.stringify(f)};` : "export default null;";
    },
    "virtual:shop-theme": () => {
      const f = file("theme.css");
      return f ? `import ${JSON.stringify(f)};` : "";
    },
  };
  return {
    name: "shop-overlay",
    resolveId: (id) => (id in modules ? `\0${id}` : undefined),
    load: (id) => (id.startsWith("\0") && id.slice(1) in modules ? modules[id.slice(1)]() : undefined),
  };
}

export default defineConfig({
  plugins: [
    shopOverlay(),
    cloudflare({ viteEnvironment: { name: "ssr" }, ...(SHOP ? { configPath: `./shops/${SHOP}/wrangler.jsonc` } : {}) }),
    tailwindcss(),
    reactRouter(),
  ],
  resolve: {
    tsconfigPaths: true,
  },
});
