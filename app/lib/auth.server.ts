import { env } from "cloudflare:workers";
import { createCookie, data, redirect } from "react-router";
import { and, eq, gt, lt } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { randomToken, sha256 } from "./crypto.server";
import { can, parsePermissions, type Permission } from "./permissions";

const ADMIN_SESSION_DAYS = 7;
const CUSTOMER_SESSION_HOURS = 24;

function cookie(name: string, maxAge: number) {
  return createCookie(name, {
    httpOnly: true,
    sameSite: "lax",
    secure: !import.meta.env.DEV,
    path: "/",
    maxAge,
    secrets: [env.SESSION_SECRET],
  });
}

const adminCookie = () => cookie("__admin", ADMIN_SESSION_DAYS * 86400);
const customerCookie = () => cookie("__buyer", CUSTOMER_SESSION_HOURS * 3600);
/** ผ่านรหัสผ่านแล้ว รอใส่รหัส 2FA (อายุ 5 นาที) */
const pending2faCookie = () => cookie("__admin_2fa", 300);

/* ------------------------------ ADMIN ------------------------------ */

export type AdminUser = {
  id: number;
  email: string;
  role: "master" | "admin";
  permissions: Permission[];
  totpEnabled: boolean;
};

export async function createAdminSession(adminId: number): Promise<string> {
  const token = randomToken(32);
  const db = getDb();
  await db.delete(schema.adminSessions).where(lt(schema.adminSessions.expiresAt, Date.now()));
  await db.insert(schema.adminSessions).values({
    id: await sha256(token), // เก็บเฉพาะ hash ใน DB
    adminId,
    expiresAt: Date.now() + ADMIN_SESSION_DAYS * 86400_000,
  });
  return adminCookie().serialize(token);
}

export async function getAdmin(request: Request): Promise<AdminUser | null> {
  const token = await adminCookie().parse(request.headers.get("Cookie"));
  if (typeof token !== "string" || !token) return null;
  const [row] = await getDb()
    .select({
      id: schema.admins.id,
      email: schema.admins.email,
      role: schema.admins.role,
      permissions: schema.admins.permissions,
      totpEnabled: schema.admins.totpEnabled,
    })
    .from(schema.adminSessions)
    .innerJoin(schema.admins, eq(schema.admins.id, schema.adminSessions.adminId))
    .where(
      and(
        eq(schema.adminSessions.id, await sha256(token)),
        gt(schema.adminSessions.expiresAt, Date.now()),
        eq(schema.admins.isActive, true),
      ),
    )
    .limit(1);
  return row ? { ...row, permissions: parsePermissions(row.permissions) } : null;
}

/**
 * ต้องล็อกอิน (และมีสิทธิ์ perm ถ้าระบุ) · 2FA เป็นตัวเลือก ไม่บังคับ
 */
export async function requireAdmin(request: Request, perm?: Permission | "master"): Promise<AdminUser> {
  const admin = await getAdmin(request);
  const url = new URL(request.url);
  if (!admin) {
    throw redirect(`/admin/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  }
  if (perm && !can(admin, perm)) {
    throw data("คุณไม่มีสิทธิ์เข้าถึงส่วนนี้ — ติดต่อ Master เพื่อขอสิทธิ์", { status: 403 });
  }
  return admin;
}

export async function destroyAllAdminSessions(adminId: number) {
  await getDb().delete(schema.adminSessions).where(eq(schema.adminSessions.adminId, adminId));
}

export function createPending2fa(adminId: number, next: string) {
  return pending2faCookie().serialize({ adminId, next, exp: Date.now() + 300_000 });
}

export async function readPending2fa(request: Request): Promise<{ adminId: number; next: string } | null> {
  const v = await pending2faCookie().parse(request.headers.get("Cookie"));
  if (!v || typeof v !== "object" || typeof v.adminId !== "number" || v.exp < Date.now()) return null;
  return { adminId: v.adminId, next: typeof v.next === "string" ? v.next : "/admin" };
}

export function clearPending2fa() {
  return pending2faCookie().serialize("", { maxAge: 0 });
}

/** ลิงก์เชิญ/รีเซ็ตรหัสผ่าน อายุ 72 ชั่วโมง */
export async function createInvite(adminId: number): Promise<string> {
  const token = randomToken(32);
  await getDb()
    .update(schema.admins)
    .set({ inviteTokenHash: await sha256(token), inviteExpiresAt: Date.now() + 72 * 3600_000 })
    .where(eq(schema.admins.id, adminId));
  return token;
}

export async function destroyAdminSession(request: Request): Promise<string> {
  const token = await adminCookie().parse(request.headers.get("Cookie"));
  if (typeof token === "string" && token) {
    await getDb()
      .delete(schema.adminSessions)
      .where(eq(schema.adminSessions.id, await sha256(token)));
  }
  return adminCookie().serialize("", { maxAge: 0 });
}

/* ----------------------------- CUSTOMER ---------------------------- */
/** หลังยืนยัน OTP ลูกค้าจะได้ cookie ที่ระบุอีเมล (ลงชื่อด้วย SESSION_SECRET) */

export async function getBuyerEmail(request: Request): Promise<string | null> {
  const v = await customerCookie().parse(request.headers.get("Cookie"));
  if (!v || typeof v !== "object" || typeof v.email !== "string") return null;
  if (typeof v.exp !== "number" || v.exp < Date.now()) return null;
  return v.email;
}

export function createBuyerSession(email: string): Promise<string> {
  return customerCookie().serialize({
    email,
    exp: Date.now() + CUSTOMER_SESSION_HOURS * 3600_000,
  });
}

export function destroyBuyerSession(): Promise<string> {
  return customerCookie().serialize("", { maxAge: 0 });
}

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const e = input.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254 ? e : null;
}
