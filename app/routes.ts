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

    // ---------- บัญชีลูกค้า ----------
    route("login", "routes/account/login.tsx"),
    route("register", "routes/account/register.tsx"),
    route("forgot", "routes/account/forgot.tsx"),
    route("reset/:token", "routes/account/reset.tsx"),
    ...prefix("account", [
      layout("routes/account/layout.tsx", [
        index("routes/account/home.tsx"),
        route("tickets", "routes/account/tickets.tsx"),
        route("tickets/new", "routes/account/ticket-new.tsx"),
        route("tickets/:code", "routes/account/ticket.tsx"),
        route("settings", "routes/account/settings.tsx"),
      ]),
    ]),
  ]),
  route("order/:token/export", "routes/shop/order-export.ts"),
  route("logout", "routes/account/logout.ts"),
  route("account/items/:id", "routes/account/item.ts"),
  route("account/copy", "routes/account/copy.ts"),
  route("auth/google", "routes/auth/google.ts"),
  route("auth/google/callback", "routes/auth/google-callback.ts"),
  route("ticket-img/*", "routes/ticket-img.ts"),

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
      route("tickets", "routes/admin/tickets.tsx"),
      route("tickets/:id", "routes/admin/ticket.tsx"),
      route("customers", "routes/admin/customers.tsx"),
      route("customers/:id", "routes/admin/customer.tsx"),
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
