import { defineConfig } from "vitest/config";

// unit test สำหรับฟังก์ชันล้วน (ไม่โหลด plugin ของ Cloudflare/React Router)
export default defineConfig({
  resolve: {
    alias: {
      "~": new URL("./app", import.meta.url).pathname,
      "cloudflare:workers": new URL("./test/cloudflare-workers-stub.ts", import.meta.url).pathname,
      "virtual:shop-ui": new URL("./test/shop-ui-stub.ts", import.meta.url).pathname,
      "virtual:shop-logo": new URL("./test/shop-logo-stub.ts", import.meta.url).pathname,
    },
  },
  test: { include: ["app/**/*.test.ts", "control/**/*.test.ts", "shared/**/*.test.ts"] },
});
