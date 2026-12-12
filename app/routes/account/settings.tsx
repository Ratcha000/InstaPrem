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
import { Icon, type IconName } from "~/components/icons";
import { shopUI } from "~/lib/shop-ui";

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

function AccountSettings({ loaderData, actionData }: Route.ComponentProps) {
  const { customer, google } = loaderData;
  const busy = useNavigation().state === "submitting";
  const [sp] = useSearchParams();
  const msg = (f: Result["form"]) =>
    actionData?.form === f ? (actionData.error ? <Alert kind="error">{actionData.error}</Alert> : actionData.ok ? <Alert kind="success">{actionData.ok}</Alert> : null) : null;

  return (
    <div className="space-y-4">
      <Section icon="user" title="ข้อมูลส่วนตัว" desc="">
        <Form method="post" className="space-y-4">
          <div>
            <label className="label" htmlFor="name">ชื่อที่ใช้แสดง</label>
            <input id="name" name="name" defaultValue={customer.name} maxLength={60} required className="input" />
          </div>
          <div>
            <div className="label">อีเมล</div>
            <div className="flex min-h-11 items-center rounded-xl bg-slate-100 px-3 text-sm text-slate-600">
              <span className="truncate">{customer.email}</span>
            </div>
            <p className="mt-1 text-xs text-slate-400"></p>
          </div>
          {msg("profile")}
          <SubmitRow>
            <button name="intent" value="profile" className="btn-primary w-full sm:w-auto sm:px-6" disabled={busy}>บันทึก</button>
          </SubmitRow>
        </Form>
      </Section>

      <Section
        icon="lock"
        title={customer.hasPassword ? "เปลี่ยนรหัสผ่าน" : "ตั้งรหัสผ่าน"}
        desc={
          customer.hasPassword
            ? ""
            : "บัญชีนี้เข้าสู่ระบบด้วย Google ตั้งรหัสผ่านไว้เพื่อเข้าสู่ระบบด้วยอีเมลได้ด้วย"
        }
      >
        <Form key={actionData?.ok ?? ""} method="post" className="space-y-4">
          {customer.hasPassword && (
            <div>
              <label className="label" htmlFor="current">รหัสผ่านปัจจุบัน</label>
              <input id="current" name="current" type="password" autoComplete="current-password" required className="input" />
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="password">รหัสผ่านใหม่</label>
              <input id="password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
              <p className="mt-1 text-xs text-slate-400">อย่างน้อย {PASSWORD_MIN} ตัวอักษร</p>
            </div>
            <div>
              <label className="label" htmlFor="confirm">ยืนยันรหัสผ่านใหม่</label>
              <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required className="input" />
            </div>
          </div>
          {msg("password")}
          <SubmitRow>
            <button name="intent" value="password" className="btn-primary w-full sm:w-auto sm:px-6" disabled={busy}>บันทึกรหัสผ่าน</button>
          </SubmitRow>
        </Form>
      </Section>

      {(google || customer.googleLinked) && (
        <Section icon="shield" title="บัญชี Google" desc="เข้าสู่ระบบได้เร็วขึ้นด้วยปุ่มเดียว">
          <div className="space-y-3">
            {sp.get("ok") === "google" && <Alert kind="success">เชื่อมบัญชี Google แล้ว</Alert>}
            {sp.get("error") === "google-linked" && <Alert kind="error">บัญชี Google นี้ถูกใช้กับบัญชีอื่นอยู่แล้ว</Alert>}
            {customer.googleLinked ? (
              <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-3 text-sm text-emerald-800">
                <Icon name="check" className="h-5 w-5" /> เชื่อมแล้ว เข้าสู่ระบบด้วยปุ่ม Google ได้
              </div>
            ) : (
              <GoogleButton next="/account/settings" label="เชื่อมบัญชี Google" />
            )}
          </div>
        </Section>
      )}

      {/* มือถือ: ปุ่มออกจากระบบ (บนคอมอยู่ที่เมนูด้านซ้าย) */}
      <Form method="post" action="/logout" className="md:hidden">
        <button className="btn w-full border border-rose-200 bg-white text-rose-600 hover:bg-rose-50">
          <Icon name="logout" className="h-5 w-5" /> ออกจากระบบ
        </button>
      </Form>
    </div>
  );
}

function Section({ icon, title, desc, children }: { icon: IconName; title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="card p-4 sm:p-5 lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-6">
      <div className="mb-4 flex gap-3 lg:mb-0 lg:block">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 lg:mb-3">
          <Icon name={icon} className="h-5 w-5" />
        </span>
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-xs text-slate-500">{desc}</p>
        </div>
      </div>
      <div>{children}</div>
    </section>
  );
}

function SubmitRow({ children }: { children: React.ReactNode }) {
  return <div className="flex justify-end pt-1">{children}</div>;
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/account-settings.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("account-settings", AccountSettings);
export type PageProps = Route.ComponentProps;
