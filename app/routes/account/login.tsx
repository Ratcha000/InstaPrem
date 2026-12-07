import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/login";
import { createCustomerSession, getCustomer, normalizeEmail } from "~/lib/auth.server";
import { verifyPassword } from "~/lib/crypto.server";
import { findCustomerByEmail, issueOtp } from "~/lib/customer.server";
import { publicConfig } from "~/lib/env.server";
import { googleEnabled } from "~/lib/google-oauth.server";
import { clientIp, rateLimit } from "~/lib/rate-limit.server";
import { safeNext } from "~/lib/safe-next";
import { verifyTurnstile } from "~/lib/turnstile.server";
import { Alert, Turnstile } from "~/components/ui";
import { AuthCard, GoogleSection } from "~/components/auth-card";

const QUERY_ERRORS: Record<string, string> = {
  google: "เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองใหม่",
  "google-off": "ร้านยังไม่เปิดใช้การเข้าสู่ระบบด้วย Google",
  inactive: "บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อร้าน",
};

export async function loader({ request }: Route.LoaderArgs) {
  const sp = new URL(request.url).searchParams;
  const next = safeNext(sp.get("next"));
  if (await getCustomer(request)) throw redirect(next);
  return {
    next,
    siteKey: publicConfig().turnstileSiteKey,
    google: googleEnabled(),
    queryError: QUERY_ERRORS[sp.get("error") ?? ""] ?? null,
  };
}

export function meta() {
  return [{ title: "เข้าสู่ระบบ" }];
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const ip = clientIp(request);
  const next = safeNext(form.get("next"));
  const email = normalizeEmail(form.get("email"));
  const password = String(form.get("password") ?? "");
  const fail = (error: string, status = 400) => data({ error, email: email ?? "" }, { status });

  if (!email || !password) return fail("กรุณากรอกอีเมลและรหัสผ่าน");
  if (!(await rateLimit(`login-ip:${ip}`, 30, 900)) || !(await rateLimit(`login:${email}`, 10, 900))) {
    return fail("พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอ 15 นาที", 429);
  }
  if (!(await verifyTurnstile(form.get("cf-turnstile-response") as string | null, ip))) {
    return fail("ยืนยันว่าไม่ใช่บอทไม่สำเร็จ กรุณาลองใหม่");
  }

  const c = await findCustomerByEmail(email);
  if (!c || !c.passwordHash || !(await verifyPassword(password, c.passwordHash))) {
    return fail(c && !c.passwordHash ? "บัญชีนี้สมัครด้วย Google กรุณากดปุ่ม Google หรือใช้ \"ลืมรหัสผ่าน\" เพื่อตั้งรหัส" : "อีเมลหรือรหัสผ่านไม่ถูกต้อง");
  }
  if (!c.isActive) return fail(QUERY_ERRORS.inactive, 403);
  if (!c.emailVerifiedAt) {
    if (await rateLimit(`otp:${email}`, 5, 3600)) await issueOtp(email, "verify");
    throw redirect(`/register?verify=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`);
  }
  return redirect(next, { headers: { "Set-Cookie": await createCustomerSession(c.id) } });
}

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const { next, siteKey, google, queryError } = loaderData;
  const busy = useNavigation().state === "submitting";
  const qs = next !== "/account" ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <AuthCard title="เข้าสู่ระบบ" subtitle={<>ยังไม่มีบัญชี? <Link to={`/register${qs}`} className="font-semibold text-brand-700">สมัครสมาชิก</Link></>}>
      {queryError && !actionData && <Alert kind="error">{queryError}</Alert>}
      <GoogleSection enabled={google} next={next} />
      <Form method="post" className="space-y-3">
        <input type="hidden" name="next" value={next} />
        <div>
          <label className="label" htmlFor="email">อีเมล</label>
          <input id="email" name="email" type="email" inputMode="email" autoComplete="email" required defaultValue={actionData?.email} className="input" />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label className="label" htmlFor="password">รหัสผ่าน</label>
            <Link to="/forgot" className="mb-1 text-xs text-brand-700">ลืมรหัสผ่าน?</Link>
          </div>
          <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
        </div>
        <Turnstile siteKey={siteKey} />
        {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}</button>
      </Form>
    </AuthCard>
  );
}
