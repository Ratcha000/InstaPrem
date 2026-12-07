import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/forgot";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { createCustomerSession, destroyAllCustomerSessions, normalizeEmail } from "~/lib/auth.server";
import { hashPassword } from "~/lib/crypto.server";
import { consumeOtp, findCustomerByEmail, issueOtp, markEmailVerified } from "~/lib/customer.server";
import { passwordProblem, PASSWORD_MIN } from "~/lib/password";
import { publicConfig } from "~/lib/env.server";
import { clientIp, rateLimit } from "~/lib/rate-limit.server";
import { verifyTurnstile } from "~/lib/turnstile.server";
import { Alert, Turnstile } from "~/components/ui";
import { AuthCard } from "~/components/auth-card";

export function loader() {
  return { siteKey: publicConfig().turnstileSiteKey };
}

export function meta() {
  return [{ title: "ลืมรหัสผ่าน" }];
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

type Result = { step: "email" | "code"; email?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const intent = form.get("intent");
  const ip = clientIp(request);
  const email = normalizeEmail(form.get("email"));
  if (!email) return data<Result>({ step: "email", error: "กรุณากรอกอีเมลให้ถูกต้อง" }, { status: 400 });

  if (intent === "send") {
    if (!(await verifyTurnstile(form.get("cf-turnstile-response") as string | null, ip))) {
      return data<Result>({ step: "email", email, error: "ยืนยันว่าไม่ใช่บอทไม่สำเร็จ" }, { status: 400 });
    }
    if (!(await rateLimit(`otp-ip:${ip}`, 10, 3600)) || !(await rateLimit(`otp:${email}`, 5, 3600))) {
      return data<Result>({ step: "email", email, error: "ขอรหัสบ่อยเกินไป กรุณารอ 1 ชั่วโมง" }, { status: 429 });
    }
    // ตอบเหมือนกันเสมอ ไม่เปิดเผยว่าอีเมลไหนมีบัญชี
    const c = await findCustomerByEmail(email);
    if (c?.isActive) await issueOtp(email, "reset");
    return { step: "code", email } as Result;
  }

  if (intent === "reset") {
    const fail = (error: string, status = 400) => data<Result>({ step: "code", email, error }, { status });
    const password = String(form.get("password") ?? "");
    const pwError = passwordProblem(password);
    if (pwError) return fail(pwError);
    if (password !== form.get("confirm")) return fail("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
    if (!(await rateLimit(`verify:${email}`, 10, 900))) return fail("ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาที", 429);
    const c = await findCustomerByEmail(email);
    if (!c || !c.isActive || !(await consumeOtp(email, "reset", form.get("code")))) return fail("รหัสไม่ถูกต้องหรือหมดอายุ");

    await getDb().update(schema.customers).set({ passwordHash: await hashPassword(password) }).where(eq(schema.customers.id, c.id));
    await markEmailVerified(c.id, email); // กรอก OTP ได้ = เป็นเจ้าของอีเมลจริง
    await destroyAllCustomerSessions(c.id); // ออกจากระบบทุกเครื่อง
    return redirect("/account", { headers: { "Set-Cookie": await createCustomerSession(c.id) } });
  }

  return data<Result>({ step: "email", error: "คำขอไม่ถูกต้อง" }, { status: 400 });
}

export default function Forgot({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state === "submitting";
  const step = actionData?.step ?? "email";

  if (step === "code") {
    return (
      <AuthCard title="ตั้งรหัสผ่านใหม่" subtitle={<>หาก <b>{actionData?.email}</b> มีบัญชีอยู่ คุณจะได้รับรหัส 6 หลักภายใน 1–2 นาที</>}>
        <Form method="post" className="space-y-3">
          <input type="hidden" name="email" value={actionData?.email} />
          <div>
            <label className="label" htmlFor="code">รหัสยืนยัน</label>
            <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus className="input text-center text-xl tracking-[.5em]" />
          </div>
          <div>
            <label className="label" htmlFor="password">รหัสผ่านใหม่ (อย่างน้อย {PASSWORD_MIN} ตัว)</label>
            <input id="password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
          </div>
          <div>
            <label className="label" htmlFor="confirm">ยืนยันรหัสผ่านใหม่</label>
            <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
          </div>
          {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
          <button name="intent" value="reset" className="btn-primary w-full" disabled={busy}>ตั้งรหัสผ่านใหม่</button>
          <Link to="/forgot" reloadDocument className="block text-center text-sm text-slate-500">เปลี่ยนอีเมล</Link>
        </Form>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="ลืมรหัสผ่าน" subtitle="กรอกอีเมลของบัญชี ระบบจะส่งรหัสยืนยันเพื่อตั้งรหัสผ่านใหม่">
      <Form method="post" className="space-y-3">
        <input name="email" type="email" inputMode="email" autoComplete="email" required placeholder="you@example.com" defaultValue={actionData?.email} className="input" />
        <Turnstile siteKey={loaderData.siteKey} />
        {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
        <button name="intent" value="send" className="btn-primary w-full" disabled={busy}>{busy ? "กำลังส่ง…" : "ส่งรหัสยืนยัน"}</button>
        <Link to="/login" className="block text-center text-sm text-slate-500">กลับไปหน้าเข้าสู่ระบบ</Link>
      </Form>
    </AuthCard>
  );
}
