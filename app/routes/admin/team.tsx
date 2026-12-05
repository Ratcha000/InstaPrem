import { useState } from "react";
import { Form, data, useNavigation } from "react-router";
import type { Route } from "./+types/team";
import { and, asc, eq, ne } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { createInvite, destroyAllAdminSessions, normalizeEmail, requireAdmin } from "~/lib/auth.server";
import { adminInviteEmail, sendEmail } from "~/lib/email.server";
import { ACTION_LABEL, PERMISSION_GROUPS, normalizePermissions, parsePermissions, type Permission } from "~/lib/permissions";
import { getSettings } from "~/lib/settings.server";
import { Alert, CopyButton, formatDate } from "~/components/ui";
import { Icon } from "~/components/icons";

export async function loader({ request }: Route.LoaderArgs) {
  const me = await requireAdmin(request, "master");
  const rows = await getDb().select().from(schema.admins).orderBy(asc(schema.admins.id));
  return {
    meId: me.id,
    admins: rows.map((a) => ({
      id: a.id,
      email: a.email,
      role: a.role,
      isActive: a.isActive,
      totpEnabled: a.totpEnabled,
      lastLoginAt: a.lastLoginAt,
      invited: !!a.inviteTokenHash && !a.lastLoginAt,
      permissions: parsePermissions(a.permissions),
    })),
  };
}

type Result = { ok?: string; error?: string; link?: string };

async function activeMasters(excludeId?: number) {
  const db = getDb();
  const conds = [eq(schema.admins.role, "master"), eq(schema.admins.isActive, true)];
  if (excludeId) conds.push(ne(schema.admins.id, excludeId));
  return db.$count(schema.admins, and(...conds));
}

export async function action({ request }: Route.ActionArgs) {
  const me = await requireAdmin(request, "master");
  const db = getDb();
  const form = await request.formData();
  const intent = String(form.get("intent"));
  const origin = new URL(request.url).origin;
  const perms = normalizePermissions(form.getAll("perm"));
  const role = form.get("role") === "master" ? "master" : "admin";

  if (intent === "create") {
    const email = normalizeEmail(form.get("email"));
    if (!email) return data<Result>({ error: "อีเมลไม่ถูกต้อง" }, { status: 400 });
    const [exists] = await db.select({ id: schema.admins.id }).from(schema.admins).where(eq(schema.admins.email, email));
    if (exists) return data<Result>({ error: "อีเมลนี้เป็นทีมงานอยู่แล้ว" }, { status: 400 });
    const [created] = await db
      .insert(schema.admins)
      .values({ email, role, passwordHash: "", permissions: JSON.stringify(perms) })
      .returning();
    const link = `${origin}/admin/invite/${await createInvite(created.id)}`;
    const { shopName } = await getSettings();
    await sendEmail(adminInviteEmail(shopName, email, link));
    await audit(me, request, { action: "create", entity: "admin", entityId: created.id, summary: `เพิ่มทีมงาน ${email} (${role})`, after: { email, role, permissions: perms } });
    return { ok: `ส่งคำเชิญไปที่ ${email} แล้ว`, link } as Result;
  }

  const id = Number(form.get("id"));
  const [target] = await db.select().from(schema.admins).where(eq(schema.admins.id, id));
  if (!target) return data<Result>({ error: "ไม่พบผู้ใช้" }, { status: 404 });
  const isSelf = target.id === me.id;

  switch (intent) {
    case "update": {
      if (isSelf && role !== target.role) return data<Result>({ error: "เปลี่ยนบทบาทของตัวเองไม่ได้" }, { status: 400 });
      if (target.role === "master" && role !== "master" && (await activeMasters(target.id)) === 0) {
        return data<Result>({ error: "ต้องมี Master อย่างน้อย 1 คน" }, { status: 400 });
      }
      const before = { role: target.role, permissions: parsePermissions(target.permissions) };
      await db.update(schema.admins).set({ role, permissions: JSON.stringify(perms) }).where(eq(schema.admins.id, id));
      await audit(me, request, { action: "update", entity: "admin", entityId: id, summary: `แก้สิทธิ์ ${target.email}`, before, after: { role, permissions: perms } });
      return { ok: `บันทึกสิทธิ์ของ ${target.email} แล้ว` } as Result;
    }
    case "suspend":
    case "activate": {
      if (isSelf) return data<Result>({ error: "ระงับบัญชีตัวเองไม่ได้" }, { status: 400 });
      const active = intent === "activate";
      if (!active && target.role === "master" && (await activeMasters(target.id)) === 0) {
        return data<Result>({ error: "ต้องมี Master อย่างน้อย 1 คน" }, { status: 400 });
      }
      await db.update(schema.admins).set({ isActive: active }).where(eq(schema.admins.id, id));
      if (!active) await destroyAllAdminSessions(id);
      await audit(me, request, { action: intent, entity: "admin", entityId: id, summary: `${active ? "เปิดใช้" : "ระงับ"}บัญชี ${target.email}` });
      return { ok: `${active ? "เปิดใช้" : "ระงับ"}บัญชี ${target.email} แล้ว` } as Result;
    }
    case "reset": {
      // ส่งลิงก์ตั้งรหัสผ่านใหม่ + รีเซ็ต 2FA (กรณีทำมือถือหาย) + ออกจากระบบทุกเครื่อง
      if (isSelf) return data<Result>({ error: "รีเซ็ตบัญชีตัวเองไม่ได้ ใช้หน้า “ความปลอดภัย” แทน" }, { status: 400 });
      await db.update(schema.admins).set({ passwordHash: "", totpEnabled: false, totpSecret: null, totpLastStep: null }).where(eq(schema.admins.id, id));
      await destroyAllAdminSessions(id);
      const link = `${origin}/admin/invite/${await createInvite(id)}`;
      const { shopName } = await getSettings();
      await sendEmail(adminInviteEmail(shopName, target.email, link, true));
      await audit(me, request, { action: "reset", entity: "admin", entityId: id, summary: `รีเซ็ตรหัสผ่าน/2FA ของ ${target.email}` });
      return { ok: `ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่ ${target.email} แล้ว`, link } as Result;
    }
    case "delete": {
      if (isSelf) return data<Result>({ error: "ลบบัญชีตัวเองไม่ได้" }, { status: 400 });
      if (target.role === "master" && (await activeMasters(target.id)) === 0) {
        return data<Result>({ error: "ต้องมี Master อย่างน้อย 1 คน" }, { status: 400 });
      }
      await db.delete(schema.admins).where(eq(schema.admins.id, id));
      await audit(me, request, { action: "delete", entity: "admin", entityId: id, summary: `ลบทีมงาน ${target.email}`, before: { email: target.email, role: target.role } });
      return { ok: `ลบ ${target.email} แล้ว` } as Result;
    }
  }
  return data<Result>({ error: "คำสั่งไม่ถูกต้อง" }, { status: 400 });
}

function PermissionPicker({ value, role, onRole }: { value: Permission[]; role: string; onRole: (r: string) => void }) {
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {[["admin", "Admin (กำหนดสิทธิ์เอง)"], ["master", "Master (ทุกสิทธิ์)"]].map(([k, l]) => (
          <label key={k} className={`flex flex-1 cursor-pointer items-center justify-center rounded-xl border px-3 py-2 text-sm ${role === k ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : "border-slate-200"}`}>
            <input type="radio" name="role" value={k} checked={role === k} onChange={() => onRole(k)} className="sr-only" />
            {l}
          </label>
        ))}
      </div>
      {role === "admin" ? (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {PERMISSION_GROUPS.map((g) => (
            <div key={g.key} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{g.label}</div>
                {g.desc && <div className="text-xs text-slate-500">{g.desc}</div>}
              </div>
              {g.actions.map((a) => (
                <label key={a} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" name="perm" value={`${g.key}:${a}`} defaultChecked={value.includes(`${g.key}:${a}` as Permission)} className="h-5 w-5 accent-brand-600" />
                  {ACTION_LABEL[a]}
                </label>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Master เห็นและแก้ไขได้ทุกอย่าง รวมถึงจัดการทีมงานและดูประวัติการแก้ไข</p>
      )}
    </div>
  );
}

function AdminRow({ a, isMe }: { a: Route.ComponentProps["loaderData"]["admins"][number]; isMe: boolean }) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<string>(a.role);
  const confirmMsg = (msg: string) => (e: React.MouseEvent) => {
    if (!confirm(msg)) e.preventDefault();
  };
  return (
    <li className={`card p-4 ${a.isActive ? "" : "opacity-60"}`}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 text-left">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-700">{a.email[0].toUpperCase()}</div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{a.email} {isMe && <span className="text-xs font-normal text-slate-500">(คุณ)</span>}</div>
          <div className="flex flex-wrap gap-1 text-xs">
            <span className={`badge ${a.role === "master" ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700"}`}>{a.role === "master" ? "Master" : "Admin"}</span>
            {!a.isActive && <span className="badge bg-rose-100 text-rose-700">ระงับ</span>}
            {a.invited && <span className="badge bg-amber-100 text-amber-800">รอตอบรับคำเชิญ</span>}
            <span className={`badge ${a.totpEnabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"}`}>2FA {a.totpEnabled ? "เปิด" : "ปิด"}</span>
            <span className="text-slate-500">ใช้งานล่าสุด {formatDate(a.lastLoginAt, true)}</span>
          </div>
        </div>
        <Icon name={open ? "chevronUp" : "chevronDown"} className="h-5 w-5 text-slate-400" />
      </button>
      {open && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <Form method="post" className="space-y-3">
            <input type="hidden" name="id" value={a.id} />
            <PermissionPicker value={a.permissions} role={role} onRole={setRole} />
            <button name="intent" value="update" className="btn-primary w-full">บันทึกสิทธิ์</button>
          </Form>
          {!isMe && (
            <Form method="post" className="grid grid-cols-3 gap-2">
              <input type="hidden" name="id" value={a.id} />
              {a.isActive ? (
                <button name="intent" value="suspend" className="btn-outline text-xs" onClick={confirmMsg(`ระงับบัญชี ${a.email}? (จะถูกออกจากระบบทันที)`)}>ระงับ</button>
              ) : (
                <button name="intent" value="activate" className="btn-outline text-xs">เปิดใช้</button>
              )}
              <button name="intent" value="reset" className="btn-outline text-xs" onClick={confirmMsg(`ส่งลิงก์ตั้งรหัสผ่านใหม่ให้ ${a.email}? รหัสเดิมและ 2FA จะใช้ไม่ได้`)}>รีเซ็ตรหัส/2FA</button>
              <button name="intent" value="delete" className="btn-outline text-xs text-rose-600" onClick={confirmMsg(`ลบ ${a.email} ออกจากทีม?`)}>ลบ</button>
            </Form>
          )}
        </div>
      )}
    </li>
  );
}

export default function Team({ loaderData, actionData }: Route.ComponentProps) {
  const { admins, meId } = loaderData;
  const [role, setRole] = useState("admin");
  const busy = useNavigation().state === "submitting";
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-bold md:text-2xl">ทีมงาน & สิทธิ์</h1>
      {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
      {actionData?.ok && (
        <Alert kind="success">
          {actionData.ok}
          {actionData.link && (
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 break-all text-xs">{actionData.link}</code>
              <CopyButton value={actionData.link} />
            </div>
          )}
          {actionData.link && <div className="mt-1 text-xs">ส่งลิงก์นี้ให้ทีมงานเองได้ หากอีเมลไม่ถึง (ใช้ได้ 72 ชม.)</div>}
        </Alert>
      )}

      <details className="card p-4" open={admins.length <= 1}>
        <summary className="cursor-pointer font-semibold">+ เพิ่มทีมงาน</summary>
        <Form method="post" className="mt-4 space-y-3" key={actionData?.ok ?? "new"}>
          <input name="email" type="email" required placeholder="อีเมลทีมงาน" className="input" />
          <PermissionPicker value={["orders:view", "orders:edit", "products:view"]} role={role} onRole={setRole} />
          <button name="intent" value="create" className="btn-primary w-full" disabled={busy}>ส่งคำเชิญ</button>
        </Form>
      </details>

      <ul className="space-y-2">
        {admins.map((a) => <AdminRow key={`${a.id}-${a.role}-${a.permissions.join()}-${a.isActive}`} a={a} isMe={a.id === meId} />)}
      </ul>
    </div>
  );
}
