import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { randomToken, sha256 } from "./crypto.server";

/**
 * บัญชีลูกค้า — ไม่ส่งอีเมลเลย (ไม่ต้องใช้บริการส่งอีเมล)
 * - สมัครด้วยอีเมล/รหัสผ่าน: ใช้ได้ทันที แต่ถือว่า "ยังไม่ยืนยันอีเมล" (emailVerifiedAt = null)
 * - เข้าด้วย Google: Google ยืนยันอีเมลให้แล้ว → emailVerifiedAt มีค่า
 */

export function cleanName(input: unknown): string {
  return String(input ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
}

/* ---------- ลิงก์ตั้งรหัสผ่านใหม่ (แอดมินสร้าง แล้วส่งให้ลูกค้าทาง LINE/Facebook เอง) ---------- */

const RESET_TTL = 24 * 3600_000;
const resetHash = (token: string) => sha256(`reset-link:${token}`);

/** สร้างลิงก์ใช้ได้ครั้งเดียว อายุ 24 ชม. (ลิงก์เก่าที่ยังไม่ใช้จะถูกยกเลิก) */
export async function createResetToken(email: string): Promise<string> {
  const token = randomToken(32);
  const db = getDb();
  await db
    .update(schema.emailOtps)
    .set({ usedAt: Date.now() })
    .where(and(eq(schema.emailOtps.email, email), eq(schema.emailOtps.purpose, "reset"), isNull(schema.emailOtps.usedAt)));
  await db.insert(schema.emailOtps).values({ email, purpose: "reset", codeHash: await resetHash(token), expiresAt: Date.now() + RESET_TTL });
  return token;
}

/** ลิงก์ยังใช้ได้ → คืนบัญชีลูกค้า (ยังไม่ใช้ลิงก์) */
export async function findResetToken(token: string) {
  if (!/^[\w-]{20,}$/.test(token)) return null;
  const [row] = await getDb()
    .select({ otpId: schema.emailOtps.id, email: schema.emailOtps.email })
    .from(schema.emailOtps)
    .where(
      and(
        eq(schema.emailOtps.codeHash, await resetHash(token)),
        eq(schema.emailOtps.purpose, "reset"),
        isNull(schema.emailOtps.usedAt),
        gt(schema.emailOtps.expiresAt, Date.now()),
      ),
    )
    .limit(1);
  if (!row) return null;
  const customer = await findCustomerByEmail(row.email);
  return customer?.isActive ? { otpId: row.otpId, customer } : null;
}

export async function markResetTokenUsed(otpId: number) {
  await getDb().update(schema.emailOtps).set({ usedAt: Date.now() }).where(eq(schema.emailOtps.id, otpId));
}

export async function findCustomerByEmail(email: string) {
  const [row] = await getDb().select().from(schema.customers).where(eq(schema.customers.email, email)).limit(1);
  return row ?? null;
}

/** ผูกออเดอร์เก่า (ซื้อก่อนมีบัญชี) ที่ใช้อีเมลเดียวกัน — เรียกเฉพาะเมื่อ Google ยืนยันแล้วว่าเป็นเจ้าของอีเมล */
export async function linkOrdersByEmail(customerId: number, email: string) {
  await getDb()
    .update(schema.orders)
    .set({ customerId })
    .where(and(eq(schema.orders.email, email), isNull(schema.orders.customerId)));
}

export type GoogleProfile = { sub: string; email: string; name: string; picture: string | null };

/**
 * หา/สร้างบัญชีจากข้อมูล Google (อีเมลยืนยันโดย Google แล้ว)
 * 1) เคยผูก Google นี้ไว้ → ใช้บัญชีนั้น
 * 2) มีบัญชีอีเมลเดียวกัน → ผูก Google เข้าไป · ถ้าบัญชีนั้นยังไม่ยืนยันอีเมล จะล้างรหัสผ่านทิ้ง
 *    (สมัครด้วยรหัสผ่านไม่ต้องยืนยันอีเมล คนอื่นจึงอาจสมัครด้วยอีเมลเราไว้ก่อน → เจ้าของจริงที่เข้าด้วย Google
 *    จะได้บัญชีคืน และรหัสของคนนั้นใช้ไม่ได้อีก · เจ้าของจริงตั้งรหัสใหม่ได้ในหน้าตั้งค่า)
 * 3) ไม่มี → สร้างใหม่
 */
export async function upsertGoogleCustomer(g: GoogleProfile) {
  const db = getDb();
  const now = Date.now();
  const [bySub] = await db.select().from(schema.customers).where(eq(schema.customers.googleSub, g.sub)).limit(1);
  if (bySub) {
    await db.update(schema.customers).set({ avatarUrl: g.picture ?? bySub.avatarUrl }).where(eq(schema.customers.id, bySub.id));
    return bySub;
  }
  const byEmail = await findCustomerByEmail(g.email);
  if (byEmail) {
    await db
      .update(schema.customers)
      .set({
        googleSub: g.sub,
        avatarUrl: byEmail.avatarUrl ?? g.picture,
        name: byEmail.name || g.name,
        emailVerifiedAt: byEmail.emailVerifiedAt ?? now,
        passwordHash: byEmail.emailVerifiedAt ? byEmail.passwordHash : null,
      })
      .where(eq(schema.customers.id, byEmail.id));
    await linkOrdersByEmail(byEmail.id, g.email);
    return byEmail;
  }
  const [created] = await db
    .insert(schema.customers)
    .values({ email: g.email, name: g.name, avatarUrl: g.picture, googleSub: g.sub, emailVerifiedAt: now })
    .returning();
  await linkOrdersByEmail(created.id, g.email);
  return created;
}
