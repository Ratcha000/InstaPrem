import { type RouteConfig, index, layout, prefix, route } from "@react-router/dev/routes";

export default [
  // ---------- หน้าร้าน ----------
  layout("routes/shop/layout.tsx", [
    index("routes/shop/home.tsx"),
    route("products", "routes/shop/products.tsx"),
    route("p/:slug", "routes/shop/product.tsx"),
    route("cart", "routes/shop/cart.tsx"),
    route("checkout", "routes/shop/checkout.tsx"),
    route("order/:token", "routes/shop/order.tsx"),
    route("orders", "routes/shop/orders.tsx"),
    route("terms", "routes/shop/terms.tsx"),
    route("privacy", "routes/shop/privacy.tsx"),
  ]),

  // ---------- หลังบ้าน ----------
  ...prefix("admin", [
    route("login", "routes/admin/login.tsx"),
    route("setup", "routes/admin/setup.tsx"),
    route("logout", "routes/admin/logout.tsx"),
    layout("routes/admin/layout.tsx", [
      index("routes/admin/dashboard.tsx"),
      route("orders", "routes/admin/orders.tsx"),
      route("orders/:id", "routes/admin/order.tsx"),
      route("products", "routes/admin/products.tsx"),
      route("products/:id", "routes/admin/product-edit.tsx"),
      route("products/:id/stock", "routes/admin/stock.tsx"),
      route("categories", "routes/admin/categories.tsx"),
      route("settings", "routes/admin/settings.tsx"),
      route("team", "routes/admin/team.tsx"),
      route("audit", "routes/admin/audit.tsx"),
      route("security", "routes/admin/security.tsx"),
    ]),
    route("invite/:token", "routes/admin/invite.tsx"),
    route("export/orders.csv", "routes/admin/export-orders.ts"),
    route("slip/*", "routes/admin/slip.ts"),
  ]),

  // ---------- resource routes ----------
  route("api/cart", "routes/api.cart.ts"),
  route("img/*", "routes/img.ts"),
  route("health", "routes/health.ts"),
] satisfies RouteConfig;
