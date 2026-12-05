import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/** เงินทั้งหมดเก็บเป็น "สตางค์" (integer) · เวลาเก็บเป็น unix ms */
const now = sql`(unixepoch() * 1000)`;

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  icon: text("icon"), // emoji หรือ key รูปใน R2
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull().default(now),
});

export const products = sqliteTable(
  "products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    categoryId: integer("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description").notNull().default(""),
    image: text("image"), // key ใน R2
    price: integer("price").notNull(),
    compareAtPrice: integer("compare_at_price"),
    durationDays: integer("duration_days"),
    screenInfo: text("screen_info"), // เช่น "1 จอ · โปรไฟล์ส่วนตัว"
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    isFeatured: integer("is_featured", { mode: "boolean" })
      .notNull()
      .default(false),
    soldCount: integer("sold_count").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => [index("products_category_idx").on(t.categoryId)],
);

export const orders = sqliteTable(
  "orders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    code: text("code").notNull().unique(), // แสดงให้ลูกค้า เช่น OD-7K2M9QXA
    token: text("token").notNull().unique(), // ลิงก์ลับสำหรับเปิดหน้าออเดอร์
    email: text("email").notNull(),
    /** pending → reviewing → paid | expired | cancelled */
    status: text("status", {
      enum: ["pending", "reviewing", "paid", "expired", "cancelled"],
    })
      .notNull()
      .default("pending"),
    subtotal: integer("subtotal").notNull(),
    discount: integer("discount").notNull().default(0),
    total: integer("total").notNull(),
    acceptedTermsAt: integer("accepted_terms_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    paidAt: integer("paid_at"),
    reviewNote: text("review_note"), // เหตุผลที่ส่งให้ admin ตรวจเอง
    ip: text("ip"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [
    index("orders_email_idx").on(t.email),
    index("orders_status_idx").on(t.status, t.expiresAt),
  ],
);

export const orderItems = sqliteTable("order_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id),
  productName: text("product_name").notNull(), // snapshot ตอนซื้อ
  qty: integer("qty").notNull(),
  unitPrice: integer("unit_price").notNull(),
});

export const stockItems = sqliteTable(
  "stock_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** JSON {email,password,profile,pin,note} เข้ารหัส AES-GCM */
    payload: text("payload").notNull(),
    /** ใช้แสดงในหลังบ้านโดยไม่ต้องถอดรหัส เช่น a***@gmail.com */
    label: text("label").notNull().default(""),
    expiresAt: integer("expires_at"),
    status: text("status", {
      enum: ["available", "reserved", "sold", "disabled"],
    })
      .notNull()
      .default("available"),
    orderId: integer("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [
    index("stock_product_status_idx").on(t.productId, t.status),
    index("stock_order_idx").on(t.orderId),
  ],
);

export const payments = sqliteTable(
  "payments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    slipKey: text("slip_key"), // key ใน R2
    /** เลขอ้างอิงธุรกรรมจากสลิป — UNIQUE กันใช้สลิปซ้ำ */
    transRef: text("trans_ref"),
    amount: integer("amount"),
    /** passed | failed | error */
    result: text("result", { enum: ["passed", "failed", "error"] }).notNull(),
    reason: text("reason"),
    raw: text("raw"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [
    uniqueIndex("payments_trans_ref_uq").on(t.transRef),
    index("payments_order_idx").on(t.orderId),
  ],
);

export const admins = sqliteTable("admins", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["master", "admin"] })
    .notNull()
    .default("admin"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  /** JSON array เช่น ["orders:view","orders:edit"] (master ได้ทุกสิทธิ์อัตโนมัติ) */
  permissions: text("permissions").notNull().default("[]"),
  totpSecret: text("totp_secret"), // เข้ารหัส AES-GCM
  totpEnabled: integer("totp_enabled", { mode: "boolean" }).notNull().default(false),
  totpLastStep: integer("totp_last_step"), // กันใช้รหัส 2FA ซ้ำ
  inviteTokenHash: text("invite_token_hash"),
  inviteExpiresAt: integer("invite_expires_at"),
  lastLoginAt: integer("last_login_at"),
  createdAt: integer("created_at").notNull().default(now),
});

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    adminId: integer("admin_id"),
    adminEmail: text("admin_email").notNull(),
    action: text("action").notNull(), // create | update | delete | approve | ...
    entity: text("entity").notNull(), // product | category | order | stock | settings | admin | auth
    entityId: text("entity_id"),
    summary: text("summary").notNull(),
    before: text("before"),
    after: text("after"),
    ip: text("ip"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("audit_entity_idx").on(t.entity, t.entityId), index("audit_created_idx").on(t.createdAt)],
);

export const adminSessions = sqliteTable("admin_sessions", {
  id: text("id").primaryKey(),
  adminId: integer("admin_id")
    .notNull()
    .references(() => admins.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
});

/** OTP สำหรับดูประวัติคำสั่งซื้อด้วยอีเมล */
export const emailOtps = sqliteTable(
  "email_otps",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    email: text("email").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: integer("expires_at").notNull(),
    usedAt: integer("used_at"),
  },
  (t) => [index("email_otps_email_idx").on(t.email)],
);

export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: integer("window_start").notNull(),
  count: integer("count").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
