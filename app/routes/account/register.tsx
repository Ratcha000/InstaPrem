import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/register";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { createCustomerSession, getCustomer, normalizeEmail } from "~/lib/auth.server";
import { hashPassword } from "~/lib/crypto.server";
import { cleanName, consumeOtp, findCustomerByEmail, issueOtp, markEmailVerified } from "~/lib/customer.server";
import { passwordProblem, PASSWORD_MIN } from "~/lib/password";
import { publicConfig } from "~/lib/env.server";
import { googleEnabled } from "~/lib/google-oauth.server";
import { clientIp, rateLimit } from "~/lib/rate-limit.server";
import { safeNext } from "~/lib/safe-next";
import { verifyTurnstile } from "~/lib/turnstile.server";
import { Alert, Turnstile } from "~/components/ui";
import { AuthCard, GoogleSection } from "~/components/auth-card";

export async function loader({ request }: Route.LoaderArgs) {
  const sp = new URL(request.url).searchParams;
  const next = safeNext(sp.get("next"));
  if (await getCustomer(request)) throw redirect(next);
  return {
    next,
    siteKey: publicConfig().turnstileSiteKey,
    google: googleEnabled(),
    verifyEmail: normalizeEmail(sp.get("verify")),
  };
}

export function meta() {
  return [{ title: "สมัครสมาชิก" }];
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

type Result = { step: "form" | "code"; email?: string; name?: string; error?: string; info?: string };

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const intent = form.get("intent");
  const ip = clientIp(request);
  const next = safeNext(form.get("next"));
  const email = normalizeEmail(form.get("email"));
  const name = cleanName(form.get("name"));

  if (intent === "register") {
    const fail = (error: string, status = 400) => data<Result>({ step: "form", email: email ?? "", name, error }, { status });
    const password = String(form.get("password") ?? "");
    if (!name) return fail("กรุณากรอกชื่อ");
    if (!email) return fail("กรุณากรอกอีเมลให้ถูกต้อง");
    const pwError = passwordProblem(password);
    if (pwError) return fail(pwError);
    if (password !== form.get("confirm")) return fail("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
    if (form.get("accept") !== "on") return fail("กรุณายอมรับเงื่อนไขการใช้งาน");
    if (!(await rateLimit(`register:${ip}`, 10, 3600))) return fail("สมัครบ่อยเกินไป กรุณารอสักครู่", 429);
    if (!(await verifyTurnstile(form.get("cf-turnstile-response") as string | null, ip))) {
      return fail("ยืนยันว่าไม่ใช่บอทไม่สำเร็จ กรุณาลองใหม่");
    }

    const existing = await findCustomerByEmail(email);
    if (existing?.emailVerifiedAt) {
      return fail("อีเมลนี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบ หรือใช้ \"ลืมรหัสผ่าน\"", 409);
    }
    const passwordHash = await hashPassword(password);
    const db = getDb();
    if (existing) {
      // ยังไม่ยืนยันอีเมล → ให้สมัครทับได้ (เจ้าของอีเมลตัวจริงต้องกรอก OTP อยู่ดี)
      await db.update(schema.customers).set({ name, passwordHash }).where(eq(schema.customers.id, existing.id));
    } else {
      await db.insert(schema.customers).values({ email, name, passwordHash });
    }
    if (!(await rateLimit(`otp:${email}`, 5, 3600))) return fail("ขอรหัสบ่อยเกินไป กรุณารอ 1 ชั่วโมง", 429);
    await issueOtp(email, "verify");
    return { step: "code", email } as Result;
  }

  if (!email) return data<Result>({ step: "form", error: "คำขอไม่ถูกต้อง" }, { status: 400 });

  if (intent === "resend") {
    const c = await findCustomerByEmail(email);
    if (c && !c.emailVerifiedAt && (await rateLimit(`otp:${email}`, 5, 3600))) await issueOtp(email, "verify");
    return { step: "code", email, info: "ส่งรหัสใหม่แล้ว (ถ้ายังไม่ได้รับ ตรวจกล่องจดหมายขยะ)" } as Result;
  }

  if (intent === "verify") {
    if (!(await rateLimit(`verify:${email}`, 10, 900))) {
      return data<Result>({ step: "code", email, error: "ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาที" }, { status: 429 });
    }
    const c = await findCustomerByEmail(email);
    if (!c || !(await consumeOtp(email, "verify", form.get("code")))) {
      return data<Result>({ step: "code", email, error: "รหัสไม่ถูกต้องหรือหมดอายุ" }, { status: 400 });
    }
    await markEmailVerified(c.id, email);
    return redirect(next, { headers: { "Set-Cookie": await createCustomerSession(c.id) } });
  }

  return data<Result>({ step: "form", error: "คำขอไม่ถูกต้อง" }, { status: 400 });
}

export default function Register({ loaderData, actionData }: Route.ComponentProps) {
  const { next, siteKey, google, verifyEmail } = loaderData;
  const busy = useNavigation().state === "submitting";
  const step = actionData?.step ?? (verifyEmail ? "code" : "form");
  const email = actionData?.email ?? verifyEmail ?? "";
  const qs = next !== "/account" ? `?next=${encodeURIComponent(next)}` : "";

  if (step === "code") {
    return (
      <AuthCard title="ยืนยันอีเมล" subtitle={<>เราส่งรหัส 6 หลักไปที่ <b>{email}</b> แล้ว (ใช้ได้ 10 นาที)</>}>
        <Form method="post" className="space-y-3">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="next" value={next} />
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            placeholder="______"
            className="input text-center text-2xl tracking-[.5em]"
          />
          {actionData?.info && <Alert kind="info">{actionData.info}</Alert>}
          {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
          <button name="intent" value="verify" className="btn-primary w-full" disabled={busy}>ยืนยันและเข้าสู่ระบบ</button>
        </Form>
        <Form method="post" className="text-center">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="next" value={next} />
          <button name="intent" value="resend" formNoValidate className="text-sm text-brand-700" disabled={busy}>ส่งรหัสอีกครั้ง</button>
        </Form>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="สมัครสมาชิก" subtitle={<>มีบัญชีแล้ว? <Link to={`/login${qs}`} className="font-semibold text-brand-700">เข้าสู่ระบบ</Link></>}>
      <GoogleSection enabled={google} next={next} />
      <Form method="post" className="space-y-3">
        <input type="hidden" name="next" value={next} />
        <div>
          <label className="label" htmlFor="name">ชื่อที่ใช้แสดง</label>
          <input id="name" name="name" autoComplete="name" required maxLength={60} defaultValue={actionData?.name} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="email">อีเมล</label>
          <input id="email" name="email" type="email" inputMode="email" autoComplete="email" required defaultValue={actionData?.email} className="input" />
          <p className="mt-1 text-xs text-slate-500">ใช้รับรหัสยืนยันและแจ้งเตือนคำสั่งซื้อ</p>
        </div>
        <div>
          <label className="label" htmlFor="password">รหัสผ่าน (อย่างน้อย {PASSWORD_MIN} ตัว)</label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
        </div>
        <div>
          <label className="label" htmlFor="confirm">ยืนยันรหัสผ่าน</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="accept" required className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" />
          <span>
            ฉันยอมรับ <Link to="/terms" target="_blank" className="font-medium text-brand-700 underline">เงื่อนไขการใช้งาน</Link> และ{" "}
            <Link to="/privacy" target="_blank" className="font-medium text-brand-700 underline">นโยบายความเป็นส่วนตัว</Link>
          </span>
        </label>
        <Turnstile siteKey={siteKey} />
        {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
        <button name="intent" value="register" className="btn-primary w-full" disabled={busy}>{busy ? "กำลังสมัคร…" : "สมัครสมาชิก"}</button>
      </Form>
    </AuthCard>
  );
}
