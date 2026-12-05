import { Form, data, redirect } from "react-router";
import type { Route } from "./+types/setup";
import { getDb, schema } from "~/db/client.server";
import { createAdminSession, normalizeEmail } from "~/lib/auth.server";
import { hashPassword } from "~/lib/crypto.server";
import { audit } from "~/lib/audit.server";
import { Alert } from "~/components/ui";

/** ตั้งค่าครั้งแรก: สร้างบัญชี Master admin ได้เฉพาะตอนที่ยังไม่มี admin เลย */
async function hasAdmin() {
  const [row] = await getDb().select({ id: schema.admins.id }).from(schema.admins).limit(1);
  return !!row;
}

export async function loader() {
  if (await hasAdmin()) throw redirect("/admin/login");
  return null;
}

export function meta() {
  return [{ title: "ตั้งค่าร้านครั้งแรก" }, { name: "robots", content: "noindex" }];
}

export async function action({ request }: Route.ActionArgs) {
  if (await hasAdmin()) throw redirect("/admin/login");
  const form = await request.formData();
  const email = normalizeEmail(form.get("email"));
  const password = String(form.get("password") ?? "");
  if (!email) return data({ error: "อีเมลไม่ถูกต้อง" }, { status: 400 });
  if (password.length < 10) return data({ error: "รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร" }, { status: 400 });
  if (password !== form.get("confirm")) return data({ error: "รหัสผ่านไม่ตรงกัน" }, { status: 400 });
  const [admin] = await getDb()
    .insert(schema.admins)
    .values({ email, passwordHash: await hashPassword(password), role: "master" })
    .returning();
  await audit(admin, request, { action: "create", entity: "admin", entityId: admin.id, summary: `สร้างบัญชี Master ${email} (ตั้งค่าครั้งแรก)` });
  return redirect("/admin/settings", { headers: { "Set-Cookie": await createAdminSession(admin.id) } });
}

export default function Setup({ actionData }: Route.ComponentProps) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Form method="post" className="card w-full max-w-sm space-y-4 p-6">
        <div>
          <h1 className="text-xl font-bold">ตั้งค่าร้านครั้งแรก</h1>
          <p className="text-sm text-slate-500">สร้างบัญชีเจ้าของร้าน (Master) ซึ่งมีสิทธิ์ทั้งหมด</p>
        </div>
        <input name="email" type="email" required placeholder="อีเมล" autoComplete="username" className="input" />
        <input name="password" type="password" required minLength={10} placeholder="รหัสผ่าน (อย่างน้อย 10 ตัว)" autoComplete="new-password" className="input" />
        <input name="confirm" type="password" required placeholder="ยืนยันรหัสผ่าน" autoComplete="new-password" className="input" />
        {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
        <button className="btn-primary w-full">สร้างบัญชี Master</button>
      </Form>
    </main>
  );
}
