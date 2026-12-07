import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/login";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import {
  clearPending2fa,
  createAdminSession,
  createPending2fa,
  getAdmin,
  normalizeEmail,
  readPending2fa,
} from "~/lib/auth.server";
import { decryptJson, verifyPassword } from "~/lib/crypto.server";
import { clientIp, isLimited, rateLimit } from "~/lib/rate-limit.server";
import { verifyTotp } from "~/lib/totp";
import { Alert } from "~/components/ui";

/** รหัสผ่านผิดได้กี่ครั้งต่อชั่วโมงต่อบัญชีแอดมิน (รวมทุก IP) */
const ADMIN_FAILS_PER_HOUR = 20;

export async function loader({ request }: Route.LoaderArgs) {
  if (await getAdmin(request)) throw redirect("/admin");
  const [any] = await getDb().select({ id: schema.admins.id }).from(schema.admins).limit(1);
  if (!any) throw redirect("/admin/setup");
  return { awaiting2fa: !!(await readPending2fa(request)) };
}

export function meta() {
  return [{ title: "เข้าสู่ระบบหลังบ้าน" }, { name: "robots", content: "noindex" }];
}

function safeNext(next: string | null) {
  return next && next.startsWith("/admin") && !next.startsWith("//") ? next : "/admin";
}

async function finishLogin(request: Request, admin: { id: number; email: string }, next: string) {
  await getDb().update(schema.admins).set({ lastLoginAt: Date.now() }).where(eq(schema.admins.id, admin.id));
  await audit(admin, request, { action: "login", entity: "auth", entityId: admin.id, summary: "เข้าสู่ระบบ" });
  const headers = new Headers();
  headers.append("Set-Cookie", await createAdminSession(admin.id));
  headers.append("Set-Cookie", await clearPending2fa());
  return redirect(next, { headers });
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const ip = clientIp(request);
  if (!(await rateLimit(`admin-login:${ip}`, 10, 900))) {
    return data({ error: "ลองเข้าสู่ระบบบ่อยเกินไป กรุณารอ 15 นาที", step: "password" as const }, { status: 429 });
  }
  const db = getDb();

  // ขั้นที่ 2: รหัส 2FA
  if (form.get("intent") === "totp") {
    const pending = await readPending2fa(request);
    if (!pending) return data({ error: "หมดเวลา กรุณาเข้าสู่ระบบใหม่", step: "password" as const }, { status: 400 });
    const [admin] = await db.select().from(schema.admins).where(eq(schema.admins.id, pending.adminId));
    if (!admin?.isActive || !admin.totpEnabled || !admin.totpSecret) {
      return data({ error: "บัญชีไม่พร้อมใช้งาน", step: "password" as const }, { status: 400 });
    }
    const secret = await decryptJson<string>(admin.totpSecret);
    const step = await verifyTotp(secret, String(form.get("code") ?? ""));
    if (step == null || (admin.totpLastStep != null && step <= admin.totpLastStep)) {
      await audit(admin, request, { action: "login_failed", entity: "auth", entityId: admin.id, summary: "รหัส 2FA ไม่ถูกต้อง" });
      return data({ error: "รหัส 2FA ไม่ถูกต้อง", step: "totp" as const }, { status: 401 });
    }
    await db.update(schema.admins).set({ totpLastStep: step }).where(eq(schema.admins.id, admin.id));
    return finishLogin(request, admin, pending.next);
  }

  // ขั้นที่ 1: อีเมล + รหัสผ่าน
  const email = normalizeEmail(form.get("email"));
  const password = String(form.get("password") ?? "");
  // นอกจากจำกัดต่อ IP แล้ว ยังจำกัดรหัสผิดต่อบัญชี (รวมทุก IP) กันการเดารหัสจากหลายเครื่อง
  // นับเฉพาะครั้งที่ผิด → แอดมินที่ใส่ถูกไม่โดนนับ · คนที่ login ค้างไว้แล้วไม่ได้รับผลกระทบ
  const failKey = email ? `admin-login-fail:${email}` : null;
  if (failKey && (await isLimited(failKey, ADMIN_FAILS_PER_HOUR, 3600))) {
    return data({ error: "บัญชีนี้ใส่รหัสผ่านผิดหลายครั้ง ถูกพักการเข้าสู่ระบบชั่วคราว กรุณารอไม่เกิน 1 ชั่วโมง", step: "password" as const }, { status: 429 });
  }
  const [admin] = email ? await db.select().from(schema.admins).where(eq(schema.admins.email, email)).limit(1) : [];
  if (!admin || !admin.isActive || !(await verifyPassword(password, admin.passwordHash))) {
    if (admin && failKey) await rateLimit(failKey, ADMIN_FAILS_PER_HOUR, 3600);
    if (admin) await audit(admin, request, { action: "login_failed", entity: "auth", entityId: admin.id, summary: admin.isActive ? "รหัสผ่านไม่ถูกต้อง" : "บัญชีถูกระงับพยายามเข้าสู่ระบบ" });
    return data({ error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง", step: "password" as const }, { status: 401 });
  }
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  if (admin.totpEnabled) {
    return data({ error: null, step: "totp" as const }, { headers: { "Set-Cookie": await createPending2fa(admin.id, next) } });
  }
  return finishLogin(request, admin, next);
}

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state === "submitting";
  const step = actionData?.step ?? (loaderData.awaiting2fa ? "totp" : "password");
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      {step === "totp" ? (
        <Form method="post" className="card w-full max-w-sm space-y-4 p-6">
          <h1 className="text-xl font-bold">ยืนยันตัวตน 2 ขั้นตอน</h1>
          <p className="text-sm text-slate-500">ใส่รหัส 6 หลักจากแอป Authenticator</p>
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus
            className="input text-center text-2xl tracking-[.5em]" placeholder="______" />
          {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
          <button name="intent" value="totp" className="btn-primary w-full" disabled={busy}>ยืนยัน</button>
          <Link to="/admin/login" reloadDocument className="block text-center text-sm text-slate-500">เริ่มใหม่</Link>
        </Form>
      ) : (
        <Form method="post" className="card w-full max-w-sm space-y-4 p-6">
          <h1 className="text-xl font-bold">เข้าสู่ระบบหลังบ้าน</h1>
          <div>
            <label className="label" htmlFor="email">อีเมล</label>
            <input id="email" name="email" type="email" autoComplete="username" required className="input" />
          </div>
          <div>
            <label className="label" htmlFor="password">รหัสผ่าน</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
          </div>
          {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
          <button className="btn-primary w-full" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}</button>
        </Form>
      )}
    </main>
  );
}
