/** virtual module จาก vite.config.ts (shopOverlay) */
declare module "virtual:shop-home" {
  import type { ComponentType } from "react";
  import type { HomeProps } from "~/routes/shop/home";
  const ShopHome: ComponentType<HomeProps> | null;
  export default ShopHome;
}
declare module "virtual:shop-theme" {}
