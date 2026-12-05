import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function getDb() {
  return drizzle(env.DB, { schema });
}

export type Db = ReturnType<typeof getDb>;
export { schema };

/** D1 แบบ raw SQL (ใช้กับ query ที่ซับซ้อน) */
export function rawDb() {
  return env.DB;
}
