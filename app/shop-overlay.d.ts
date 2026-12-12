/** virtual module จาก vite.config.ts (shopOverlay) — ไฟล์เฉพาะร้านใน shops/<SHOP>/ */

/** { ชื่อ: คอมโพเนนต์ } เฉพาะไฟล์ที่ร้านมี — ดู app/lib/shop-ui-names.ts */
declare module "virtual:shop-ui" {
  import type { ComponentType } from "react";
  const overrides: Partial<Record<string, ComponentType<any>>>;
  export default overrides;
}
/** URL ของ shops/<SHOP>/logo.* หรือ null */
declare module "virtual:shop-logo" {
  const logo: string | null;
  export default logo;
}
declare module "virtual:shop-theme" {}
