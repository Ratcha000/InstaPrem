import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/register";
import { getDb, schema } from "~/db/client.server";
import { createCustomerSession, getCustomer, normalizeEmail } from "~/lib/auth.server";
import { hashPassword } from "~/lib/crypto.server";
import { cleanName, findCustomerByEmail } from "~/lib/customer.server";
import { publicConfig } from "~/lib/env.server";
import { googleEnabled } from "~/lib/google-oauth.server";
import { passwordProblem, PASSWORD_MIN } from "~/lib/password";
import { clientIp, rateLimit } from "~/lib/rate-limit.server";
import { safeNext } from "~/lib/safe-next";
import { verifyTurnstile } from "~/lib/turnstile.server";
import { Alert, Turnstile } from "~/components/ui";
import { AuthCard, GoogleSection } from "~/components/auth-card";
import { shopUI } from "~/lib/shop-ui";

export async function loader({ request }: Route.LoaderArgs) {
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  if (await getCustomer(request)) throw redirect(next);
  return { next, siteKey: publicConfig().turnstileSiteKey, google: googleEnabled() };
}

export function meta() {
  return [{ title: "สมัครสมาชิก" }];
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

/** สมัครแล้วเข้าใช้ได้ทันที (ไม่ส่งอีเมลยืนยัน) */
export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const ip = clientIp(request);
  const next = safeNext(form.get("next"));
  const email = normalizeEmail(form.get("email"));
  const name = cleanName(form.get("name"));
  const password = String(form.get("password") ?? "");
  const fail = (error: string, status = 400) => data({ email: email ?? "", name, error }, { status });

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
  if (await findCustomerByEmail(email)) {
    return fail("อีเมลนี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบ", 409);
  }

  const [created] = await getDb()
    .insert(schema.customers)
    .values({ email, name, passwordHash: await hashPassword(password) })
    .onConflictDoNothing()
    .returning({ id: schema.customers.id });
  if (!created) return fail("อีเมลนี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบ", 409);
  return redirect(next, { headers: { "Set-Cookie": await createCustomerSession(created.id) } });
}

function Register({ loaderData, actionData }: Route.ComponentProps) {
  const { next, siteKey, google } = loaderData;
  const busy = useNavigation().state === "submitting";
  const qs = next !== "/account" ? `?next=${encodeURIComponent(next)}` : "";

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
          <p className="mt-1 text-xs text-slate-500">ใช้เป็นชื่อเข้าสู่ระบบ กรุณาจำให้ได้</p>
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
        <button className="btn-primary w-full" disabled={busy}>{busy ? "กำลังสมัคร…" : "สมัครสมาชิก"}</button>
      </Form>
    </AuthCard>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/register.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("register", Register);
export type PageProps = Route.ComponentProps;
