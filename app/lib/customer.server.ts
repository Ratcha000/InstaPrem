import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { randomDigits, sha256 } from "./crypto.server";
import { otpEmail, sendEmail } from "./email.server";
import { getSettings } from "./settings.server";

const OTP_TTL = 10 * 60_000;
type OtpPurpose = "verify" | "reset";

export function cleanName(input: unknown): string {
  return String(input ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
}

/** ส่ง OTP 6 หลักไปที่อีเมล */
export async function issueOtp(email: string, purpose: OtpPurpose) {
  const code = randomDigits(6);
  await getDb()
    .insert(schema.emailOtps)
    .values({ email, purpose, codeHash: await sha256(`${purpose}:${email}:${code}`), expiresAt: Date.now() + OTP_TTL });
  const settings = await getSettings();
  await sendEmail(otpEmail(settings.shopName, email, code, purpose === "verify" ? "ยืนยันอีเมลสำหรับสมัครสมาชิก" : "ตั้งรหัสผ่านใหม่"));
}

/** ตรวจ OTP ล่าสุดของอีเมลนั้น (ผิดได้ไม่เกิน 5 ครั้งต่อรหัส) · ถูกต้อง = ใช้แล้วทิ้ง */
export async function consumeOtp(email: string, purpose: OtpPurpose, input: unknown): Promise<boolean> {
  const code = String(input ?? "").replace(/\D/g, "");
  const db = getDb();
  const [otp] = await db
    .select()
    .from(schema.emailOtps)
    .where(
      and(
        eq(schema.emailOtps.email, email),
        eq(schema.emailOtps.purpose, purpose),
        isNull(schema.emailOtps.usedAt),
        gt(schema.emailOtps.expiresAt, Date.now()),
      ),
    )
    .orderBy(desc(schema.emailOtps.id))
    .limit(1);
  if (!otp) return false;
  if (otp.attempts >= 5 || otp.codeHash !== (await sha256(`${purpose}:${email}:${code}`))) {
    await db.update(schema.emailOtps).set({ attempts: otp.attempts + 1 }).where(eq(schema.emailOtps.id, otp.id));
    return false;
  }
  await db.update(schema.emailOtps).set({ usedAt: Date.now() }).where(eq(schema.emailOtps.id, otp.id));
  return true;
}

export async function findCustomerByEmail(email: string) {
  const [row] = await getDb().select().from(schema.customers).where(eq(schema.customers.email, email)).limit(1);
  return row ?? null;
}

/** ผูกออเดอร์เก่า (ซื้อก่อนมีบัญชี) ที่ใช้อีเมลเดียวกัน — เรียกเฉพาะเมื่อยืนยันแล้วว่าเป็นเจ้าของอีเมล */
export async function linkOrdersByEmail(customerId: number, email: string) {
  await getDb()
    .update(schema.orders)
    .set({ customerId })
    .where(and(eq(schema.orders.email, email), isNull(schema.orders.customerId)));
}

export async function markEmailVerified(customerId: number, email: string) {
  await getDb()
    .update(schema.customers)
    .set({ emailVerifiedAt: Date.now() })
    .where(and(eq(schema.customers.id, customerId), isNull(schema.customers.emailVerifiedAt)));
  await linkOrdersByEmail(customerId, email);
}

export type GoogleProfile = { sub: string; email: string; name: string; picture: string | null };

/**
 * หา/สร้างบัญชีจากข้อมูล Google (อีเมลยืนยันโดย Google แล้ว)
 * 1) เคยผูก Google นี้ไว้ → ใช้บัญชีนั้น
 * 2) มีบัญชีอีเมลเดียวกัน → ผูก Google เข้าไป · ถ้าบัญชีนั้นยังไม่ยืนยันอีเมล จะล้างรหัสผ่านทิ้ง
 *    (กันกรณีคนอื่นสมัครด้วยอีเมลเราไว้ก่อนแล้วรอเรายืนยันให้)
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
