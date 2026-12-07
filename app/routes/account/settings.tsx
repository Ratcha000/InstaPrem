import { Form, data, useNavigation, useSearchParams } from "react-router";
import type { Route } from "./+types/settings";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { createCustomerSession, destroyAllCustomerSessions, requireCustomer } from "~/lib/auth.server";
import { hashPassword, verifyPassword } from "~/lib/crypto.server";
import { cleanName } from "~/lib/customer.server";
import { passwordProblem, PASSWORD_MIN } from "~/lib/password";
import { googleEnabled } from "~/lib/google-oauth.server";
import { rateLimit } from "~/lib/rate-limit.server";
import { Alert, GoogleButton } from "~/components/ui";

export async function loader({ request }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  return { customer, google: googleEnabled() };
}

export function meta() {
  return [{ title: "ตั้งค่าบัญชี" }];
}

type Result = { form: "profile" | "password"; ok?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const customer = await requireCustomer(request);
  const form = await request.formData();
  const db = getDb();

  if (form.get("intent") === "profile") {
    const name = cleanName(form.get("name"));
    if (!name) return data<Result>({ form: "profile", error: "กรุณากรอกชื่อ" }, { status: 400 });
    await db.update(schema.customers).set({ name }).where(eq(schema.customers.id, customer.id));
    return { form: "profile", ok: "บันทึกแล้ว" } as Result;
  }

  if (form.get("intent") === "password") {
    const fail = (error: string, status = 400) => data<Result>({ form: "password", error }, { status });
    if (!(await rateLimit(`pw-change:${customer.id}`, 10, 900))) return fail("ลองบ่อยเกินไป กรุณารอ 15 นาที", 429);
    const [row] = await db.select({ hash: schema.customers.passwordHash }).from(schema.customers).where(eq(schema.customers.id, customer.id));
    if (row?.hash && !(await verifyPassword(String(form.get("current") ?? ""), row.hash))) return fail("รหัสผ่านปัจจุบันไม่ถูกต้อง");
    const password = String(form.get("password") ?? "");
    const problem = passwordProblem(password);
    if (problem) return fail(problem);
    if (password !== form.get("confirm")) return fail("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
    await db.update(schema.customers).set({ passwordHash: await hashPassword(password) }).where(eq(schema.customers.id, customer.id));
    // ออกจากระบบเครื่องอื่นทั้งหมด แล้วออก session ใหม่ให้เครื่องนี้
    await destroyAllCustomerSessions(customer.id);
    return data<Result>(
      { form: "password", ok: "เปลี่ยนรหัสผ่านแล้ว (ออกจากระบบอุปกรณ์อื่นทั้งหมด)" },
      { headers: { "Set-Cookie": await createCustomerSession(customer.id) } },
    );
  }

  return data<Result>({ form: "profile", error: "คำขอไม่ถูกต้อง" }, { status: 400 });
}

export default function AccountSettings({ loaderData, actionData }: Route.ComponentProps) {
  const { customer, google } = loaderData;
  const busy = useNavigation().state === "submitting";
  const [sp] = useSearchParams();
  const msg = (f: Result["form"]) =>
    actionData?.form === f ? (actionData.error ? <Alert kind="error">{actionData.error}</Alert> : actionData.ok ? <Alert kind="success">{actionData.ok}</Alert> : null) : null;

  return (
    <div className="space-y-4">
      <Form method="post" className="card space-y-3 p-4">
        <h2 className="font-semibold">ข้อมูลส่วนตัว</h2>
        <div>
          <label className="label" htmlFor="name">ชื่อที่ใช้แสดง</label>
          <input id="name" name="name" defaultValue={customer.name} maxLength={60} required className="input" />
        </div>
        <div>
          <div className="label">อีเมล</div>
          <div className="text-sm text-slate-600">{customer.email}</div>
        </div>
        {msg("profile")}
        <button name="intent" value="profile" className="btn-primary" disabled={busy}>บันทึก</button>
      </Form>

      <Form key={actionData?.ok ?? ""} method="post" className="card space-y-3 p-4">
        <h2 className="font-semibold">{customer.hasPassword ? "เปลี่ยนรหัสผ่าน" : "ตั้งรหัสผ่าน"}</h2>
        {!customer.hasPassword && <p className="text-sm text-slate-500">บัญชีนี้เข้าสู่ระบบด้วย Google ตั้งรหัสผ่านไว้เพื่อเข้าสู่ระบบด้วยอีเมลได้ด้วย</p>}
        {customer.hasPassword && (
          <div>
            <label className="label" htmlFor="current">รหัสผ่านปัจจุบัน</label>
            <input id="current" name="current" type="password" autoComplete="current-password" required className="input" />
          </div>
        )}
        <div>
          <label className="label" htmlFor="password">รหัสผ่านใหม่ (อย่างน้อย {PASSWORD_MIN} ตัว)</label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
        </div>
        <div>
          <label className="label" htmlFor="confirm">ยืนยันรหัสผ่านใหม่</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
        </div>
        {msg("password")}
        <button name="intent" value="password" className="btn-primary" disabled={busy}>บันทึกรหัสผ่าน</button>
      </Form>

      {(google || customer.googleLinked) && (
        <div className="card space-y-3 p-4">
          <h2 className="font-semibold">บัญชี Google</h2>
          {sp.get("ok") === "google" && <Alert kind="success">เชื่อมบัญชี Google แล้ว</Alert>}
          {sp.get("error") === "google-linked" && <Alert kind="error">บัญชี Google นี้ถูกใช้กับบัญชีอื่นอยู่แล้ว</Alert>}
          {customer.googleLinked ? (
            <p className="text-sm text-emerald-700">เชื่อมแล้ว — เข้าสู่ระบบด้วยปุ่ม Google ได้</p>
          ) : (
            <GoogleButton next="/account/settings" label="เชื่อมบัญชี Google" />
          )}
        </div>
      )}
    </div>
  );
}
