import { defineConfig } from "drizzle-kit";

// สร้างไฟล์ migration: npm run db:generate  → ใช้ wrangler d1 migrations apply
export default defineConfig({
  dialect: "sqlite",
  schema: "./app/db/schema.ts",
  out: "./migrations",
});
