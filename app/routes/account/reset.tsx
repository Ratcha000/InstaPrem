import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/reset";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { createCustomerSession, destroyAllCustomerSessions } from "~/lib/auth.server";
import { hashPassword } from "~/lib/crypto.server";
import { findResetToken, markResetTokenUsed } from "~/lib/customer.server";
import { passwordProblem, PASSWORD_MIN } from "~/lib/password";
import { clientIp, rateLimit } from "~/lib/rate-limit.server";
import { Alert } from "~/components/ui";
import { AuthCard } from "~/components/auth-card";
import { shopUI } from "~/lib/shop-ui";

/** /reset/:token — ลิงก์ตั้งรหัสผ่านใหม่ที่แอดมินสร้างให้ (ใช้ได้ครั้งเดียว) */
export async function loader({ params }: Route.LoaderArgs) {
  const found = await findResetToken(params.token);
  return { valid: !!found, email: found?.customer.email ?? null };
}

export function meta() {
  return [{ title: "ตั้งรหัสผ่านใหม่" }, { name: "robots", content: "noindex" }];
}

export function headers() {
  return { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
}

export async function action({ request, params }: Route.ActionArgs) {
  if (!(await rateLimit(`reset:${clientIp(request)}`, 20, 900))) {
    return data({ error: "ลองบ่อยเกินไป กรุณารอ 15 นาที" }, { status: 429 });
  }
  const found = await findResetToken(params.token);
  if (!found) return data({ error: "ลิงก์หมดอายุหรือถูกใช้ไปแล้ว กรุณาขอลิงก์ใหม่จากร้าน" }, { status: 400 });
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  const problem = passwordProblem(password);
  if (problem) return data({ error: problem }, { status: 400 });
  if (password !== form.get("confirm")) return data({ error: "รหัสผ่านทั้งสองช่องไม่ตรงกัน" }, { status: 400 });

  await markResetTokenUsed(found.otpId);
  await getDb().update(schema.customers).set({ passwordHash: await hashPassword(password) }).where(eq(schema.customers.id, found.customer.id));
  await destroyAllCustomerSessions(found.customer.id); // ออกจากระบบทุกเครื่อง
  return redirect("/account", { headers: { "Set-Cookie": await createCustomerSession(found.customer.id) } });
}

function Reset({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state === "submitting";
  if (!loaderData.valid) {
    return (
      <AuthCard title="ลิงก์ใช้ไม่ได้">
        <Alert kind="error">ลิงก์หมดอายุหรือถูกใช้ไปแล้ว กรุณาขอลิงก์ใหม่จากร้าน</Alert>
        <Link to="/login" className="btn-outline w-full">ไปหน้าเข้าสู่ระบบ</Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="ตั้งรหัสผ่านใหม่" subtitle={<>สำหรับบัญชี <b>{loaderData.email}</b></>}>
      <Form method="post" className="space-y-3">
        <div>
          <label className="label" htmlFor="password">รหัสผ่านใหม่ (อย่างน้อย {PASSWORD_MIN} ตัว)</label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required autoFocus className="input" />
        </div>
        <div>
          <label className="label" htmlFor="confirm">ยืนยันรหัสผ่านใหม่</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
        </div>
        {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
        <button className="btn-primary w-full" disabled={busy}>บันทึกและเข้าสู่ระบบ</button>
      </Form>
    </AuthCard>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/reset.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("reset", Reset);
export type PageProps = Route.ComponentProps;
