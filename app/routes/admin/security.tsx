import { Form, data, redirect, useNavigation, useSearchParams } from "react-router";
import type { Route } from "./+types/security";
import { renderSVG } from "uqr";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { decryptJson, encryptJson, hashPassword, verifyPassword } from "~/lib/crypto.server";
import { getSettings } from "~/lib/settings.server";
import { newTotpSecret, otpauthUrl, verifyTotp } from "~/lib/totp";
import { Alert, CopyButton } from "~/components/ui";

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request);
  const db = getDb();
  const [row] = await db.select().from(schema.admins).where(eq(schema.admins.id, admin.id));
  if (row.totpEnabled) return { admin, enabled: true as const, setup: null };

  // เตรียม secret ใหม่ (ยังไม่เปิดใช้จนกว่าจะยืนยันรหัส)
  let secret = row.totpSecret ? await decryptJson<string>(row.totpSecret) : null;
  if (!secret) {
    secret = newTotpSecret();
    await db.update(schema.admins).set({ totpSecret: await encryptJson(secret) }).where(eq(schema.admins.id, admin.id));
  }
  const { shopName } = await getSettings();
  const url = otpauthUrl(secret, admin.email, shopName);
  return { admin, enabled: false as const, setup: { secret, qr: renderSVG(url, { border: 1 }) } };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const db = getDb();
  const form = await request.formData();
  const intent = form.get("intent");
  const [row] = await db.select().from(schema.admins).where(eq(schema.admins.id, admin.id));

  if (intent === "enable") {
    if (!row.totpSecret) return data({ error: "กรุณารีเฟรชหน้าแล้วลองใหม่" }, { status: 400 });
    const step = await verifyTotp(await decryptJson<string>(row.totpSecret), String(form.get("code") ?? ""));
    if (step == null) return data({ error: "รหัสไม่ถูกต้อง ตรวจสอบเวลาในมือถือให้ตรง แล้วลองใหม่" }, { status: 400 });
    await db.update(schema.admins).set({ totpEnabled: true, totpLastStep: step }).where(eq(schema.admins.id, admin.id));
    await audit(admin, request, { action: "enable_2fa", entity: "admin", entityId: admin.id, summary: "เปิดใช้ 2FA" });
    return redirect("/admin/security?enabled=1");
  }
  if (intent === "disable") {
    await db.update(schema.admins).set({ totpEnabled: false, totpSecret: null, totpLastStep: null }).where(eq(schema.admins.id, admin.id));
    await audit(admin, request, { action: "disable_2fa", entity: "admin", entityId: admin.id, summary: "ปิด 2FA" });
    return { ok: "ปิด 2FA แล้ว" };
  }
  if (intent === "password") {
    const current = String(form.get("current") ?? "");
    const next = String(form.get("password") ?? "");
    if (!(await verifyPassword(current, row.passwordHash))) return data({ error: "รหัสผ่านปัจจุบันไม่ถูกต้อง" }, { status: 400 });
    if (next.length < 10) return data({ error: "รหัสผ่านใหม่ต้องยาวอย่างน้อย 10 ตัวอักษร" }, { status: 400 });
    if (next !== form.get("confirm")) return data({ error: "รหัสผ่านใหม่ไม่ตรงกัน" }, { status: 400 });
    await db.update(schema.admins).set({ passwordHash: await hashPassword(next) }).where(eq(schema.admins.id, admin.id));
    await audit(admin, request, { action: "change_password", entity: "admin", entityId: admin.id, summary: "เปลี่ยนรหัสผ่าน" });
    return { ok: "เปลี่ยนรหัสผ่านแล้ว" };
  }
  return data({ error: "คำสั่งไม่ถูกต้อง" }, { status: 400 });
}

export default function Security({ loaderData, actionData }: Route.ComponentProps) {
  const { admin, enabled, setup } = loaderData;
  const [sp] = useSearchParams();
  const busy = useNavigation().state === "submitting";
  const err = actionData && "error" in actionData ? actionData.error : null;
  const ok = actionData && "ok" in actionData ? actionData.ok : null;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-xl font-bold md:text-2xl">ความปลอดภัยบัญชี</h1>
      {sp.get("enabled") && <Alert kind="success">เปิดใช้ 2FA แล้ว ครั้งต่อไปที่เข้าสู่ระบบจะต้องใส่รหัสจากแอป</Alert>}
      {err && <Alert kind="error">{err}</Alert>}
      {ok && <Alert kind="success">{ok}</Alert>}

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">ยืนยันตัวตน 2 ขั้นตอน (2FA) <span className="text-sm font-normal text-slate-500">— ไม่บังคับ</span></h2>
        {enabled ? (
          <>
            <p className="text-sm font-medium text-emerald-700">เปิดใช้งานอยู่</p>
            <Form method="post">
              <button name="intent" value="disable" className="btn-outline text-rose-600" disabled={busy}>ปิด 2FA</button>
            </Form>
          </>
        ) : (
          setup && (
            <Form method="post" className="space-y-3">
              <p className="text-sm text-slate-500">เปิดไว้จะปลอดภัยขึ้น: แม้รหัสผ่านหลุด คนอื่นก็เข้าไม่ได้ถ้าไม่มีมือถือของคุณ</p>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
                <li>ติดตั้งแอป Google Authenticator, Microsoft Authenticator หรือ Authy</li>
                <li>สแกน QR ด้านล่าง (หรือพิมพ์รหัสลับเอง)</li>
                <li>ใส่รหัส 6 หลักที่แอปแสดงเพื่อยืนยัน</li>
              </ol>
              <div className="mx-auto w-52 rounded-xl border border-slate-200 bg-white p-2 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: setup.qr }} />
              <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
                <code className="flex-1 break-all text-xs">{setup.secret}</code>
                <CopyButton value={setup.secret} />
              </div>
              <input name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} required placeholder="รหัส 6 หลัก" className="input text-center text-xl tracking-[.4em]" />
              <button name="intent" value="enable" className="btn-primary w-full" disabled={busy}>เปิดใช้ 2FA</button>
            </Form>
          )
        )}
      </section>

      <Form method="post" className="card space-y-3 p-4" key={ok ?? "pw"}>
        <h2 className="font-semibold">เปลี่ยนรหัสผ่าน</h2>
        <input name="current" type="password" required autoComplete="current-password" placeholder="รหัสผ่านปัจจุบัน" className="input" />
        <input name="password" type="password" required minLength={10} autoComplete="new-password" placeholder="รหัสผ่านใหม่ (อย่างน้อย 10 ตัว)" className="input" />
        <input name="confirm" type="password" required autoComplete="new-password" placeholder="ยืนยันรหัสผ่านใหม่" className="input" />
        <button name="intent" value="password" className="btn-outline w-full" disabled={busy}>เปลี่ยนรหัสผ่าน</button>
      </Form>
    </div>
  );
}
