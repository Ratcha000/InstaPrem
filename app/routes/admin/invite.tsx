import { Form, data, redirect } from "react-router";
import type { Route } from "./+types/invite";
import { and, eq, gt } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { createAdminSession, destroyAllAdminSessions } from "~/lib/auth.server";
import { hashPassword, sha256 } from "~/lib/crypto.server";
import { Alert } from "~/components/ui";

async function findInvite(token: string) {
  const [row] = await getDb()
    .select()
    .from(schema.admins)
    .where(and(eq(schema.admins.inviteTokenHash, await sha256(token)), gt(schema.admins.inviteExpiresAt, Date.now()), eq(schema.admins.isActive, true)))
    .limit(1);
  return row ?? null;
}

export async function loader({ params }: Route.LoaderArgs) {
  const row = await findInvite(params.token);
  if (!row) throw data("ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอลิงก์ใหม่จาก Master", { status: 404 });
  return { email: row.email };
}

export function meta() {
  return [{ title: "ตั้งรหัสผ่าน" }, { name: "robots", content: "noindex" }];
}

export async function action({ request, params }: Route.ActionArgs) {
  const row = await findInvite(params.token);
  if (!row) throw data("ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว", { status: 404 });
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  if (password.length < 10) return data({ error: "รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร" }, { status: 400 });
  if (password !== form.get("confirm")) return data({ error: "รหัสผ่านไม่ตรงกัน" }, { status: 400 });
  await getDb()
    .update(schema.admins)
    .set({ passwordHash: await hashPassword(password), inviteTokenHash: null, inviteExpiresAt: null, lastLoginAt: Date.now() })
    .where(eq(schema.admins.id, row.id));
  await destroyAllAdminSessions(row.id);
  await audit(row, request, { action: "set_password", entity: "admin", entityId: row.id, summary: "ตั้งรหัสผ่านจากลิงก์เชิญ" });
  return redirect("/admin", { headers: { "Set-Cookie": await createAdminSession(row.id) } });
}

export default function Invite({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Form method="post" className="card w-full max-w-sm space-y-4 p-6">
        <div>
          <h1 className="text-xl font-bold">ตั้งรหัสผ่าน</h1>
          <p className="text-sm text-slate-500">{loaderData.email}</p>
        </div>
        <input name="password" type="password" required minLength={10} autoComplete="new-password" placeholder="รหัสผ่าน (อย่างน้อย 10 ตัว)" className="input" />
        <input name="confirm" type="password" required autoComplete="new-password" placeholder="ยืนยันรหัสผ่าน" className="input" />
        {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
        <button className="btn-primary w-full">บันทึกและเข้าสู่ระบบ</button>
      </Form>
    </main>
  );
}
