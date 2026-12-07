import { Form, useNavigation } from "react-router";
import type { Route } from "./+types/settings";
import { renderSVG } from "uqr";
import { audit, diff } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { can } from "~/lib/permissions";
import { promptPayPayload } from "~/lib/promptpay";
import { DEFAULT_SETTINGS, getSettings, saveSettings, type ShopSettings } from "~/lib/settings.server";
import { Alert } from "~/components/ui";

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "settings:view");
  const settings = await getSettings();
  return {
    canEdit: can(admin, "settings:edit"),
    settings,
    qr: settings.promptpayId ? renderSVG(promptPayPayload(settings.promptpayId, 100), { border: 1 }) : null,
  };
}

/** ช่วงที่ยอมรับของค่าตัวเลข — เช่น เวลาชำระเงินนานเกินไป = สต็อกถูกจองค้างนาน */
const NUMBER_RANGES: Partial<Record<keyof ShopSettings, { min: number; max: number; label: string }>> = {
  orderTimeoutMinutes: { min: 5, max: 120, label: "เวลาชำระเงิน (นาที)" },
  lowStockThreshold: { min: 1, max: 1000, label: "แจ้งเตือนสต็อกต่ำกว่า" },
};
/** ความยาวสูงสุดของข้อความแต่ละช่อง */
const TEXT_MAX: Partial<Record<keyof ShopSettings, number>> = {
  shopName: 60,
  tagline: 200,
  contactLine: 200,
  promptpayId: 30,
  bankName: 100,
  bankAccountNumber: 30,
  bankAccountName: 100,
  receiverNames: 1000,
  termsText: 10000,
};

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request, "settings:edit");
  const form = await request.formData();
  const values: Partial<ShopSettings> = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof ShopSettings)[]) {
    const v = form.get(key);
    if (v == null) continue;
    if (typeof DEFAULT_SETTINGS[key] === "number") {
      const n = Number(v);
      const r = NUMBER_RANGES[key];
      if (String(v).trim() === "" || !Number.isInteger(n) || (r && (n < r.min || n > r.max))) {
        return { error: r ? `${r.label} ต้องเป็นจำนวนเต็ม ${r.min}–${r.max}` : `ค่า ${key} ไม่ถูกต้อง` };
      }
      (values as Record<string, unknown>)[key] = n;
    } else {
      const text = String(v).trim();
      const max = TEXT_MAX[key] ?? 1000;
      if (text.length > max) return { error: `ข้อความยาวเกินไป (สูงสุด ${max.toLocaleString()} ตัวอักษร)` };
      (values as Record<string, unknown>)[key] = text;
    }
  }
  if (values.promptpayId) {
    const digits = values.promptpayId.replace(/\D/g, "");
    if (![10, 13, 15].includes(digits.length)) return { error: "พร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก, เลขบัตร 13 หลัก หรือ e-wallet 15 หลัก" };
    values.promptpayId = digits;
  }
  const old = await getSettings();
  await saveSettings(values);
  const d = diff(old as unknown as Record<string, unknown>, values);
  if (d.changed) await audit(admin, request, { action: "update", entity: "settings", summary: `แก้ไขตั้งค่าร้าน: ${Object.keys(d.after).join(", ")}`, before: d.before, after: d.after });
  return { ok: "บันทึกการตั้งค่าแล้ว" };
}

function Field({ name, label, hint, s, textarea, type = "text" }: { name: keyof ShopSettings; label: string; hint?: string; s: ShopSettings; textarea?: boolean; type?: string }) {
  const range = NUMBER_RANGES[name];
  const maxLength = TEXT_MAX[name];
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      {textarea ? (
        <textarea id={name} name={name} rows={6} maxLength={maxLength} defaultValue={String(s[name])} className="input" />
      ) : (
        <input id={name} name={name} type={type} min={range?.min} max={range?.max} maxLength={range ? undefined : maxLength} defaultValue={String(s[name])} className="input" />
      )}
      {(hint || range) && <p className="mt-1 text-xs text-slate-500">{hint ?? `${range!.min}–${range!.max}`}</p>}
    </div>
  );
}

export default function Settings({ loaderData, actionData }: Route.ComponentProps) {
  const { settings: s, qr, canEdit } = loaderData;
  const busy = useNavigation().state === "submitting";
  return (
    <Form method="post" className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-bold md:text-2xl">ตั้งค่าร้าน</h1>

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">ข้อมูลร้าน</h2>
        <Field name="shopName" label="ชื่อร้าน" s={s} />
        <Field name="tagline" label="คำโปรย (แสดงหน้าแรก)" s={s} />
        <Field name="contactLine" label="ช่องทางติดต่อ" hint="เช่น LINE: @myshop" s={s} />
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">การรับเงิน</h2>
        <Field name="promptpayId" label="พร้อมเพย์ (เบอร์มือถือ / เลขบัตรประชาชน)" hint="ใช้สร้าง QR พร้อมยอดเงินอัตโนมัติ" s={s} />
        {qr && (
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
            <div className="w-24 shrink-0 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
            QR ทดสอบ ฿1.00 — ลองสแกนด้วยแอปธนาคารว่าชื่อบัญชีถูกต้อง (ไม่ต้องโอน)
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field name="bankName" label="ธนาคาร" s={s} />
          <Field name="bankAccountNumber" label="เลขบัญชี" s={s} />
        </div>
        <Field name="bankAccountName" label="ชื่อบัญชี" s={s} />
        <Field
          name="receiverNames"
          label="ชื่อผู้รับเพิ่มเติมสำหรับตรวจสลิป (บรรทัดละชื่อ)"
          hint="ระบบตรวจว่าเงินเข้าบัญชีร้านจริงจากเลขบัญชี/พร้อมเพย์ ถ้าสลิปไม่มีเลขบัญชีจะใช้ชื่อ เช่น ชื่อภาษาอังกฤษ"
          textarea
          s={s}
        />
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">คำสั่งซื้อ</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field name="orderTimeoutMinutes" label="เวลาชำระเงิน (นาที)" type="number" s={s} />
          <Field name="lowStockThreshold" label="แจ้งเตือนสต็อกต่ำกว่า" type="number" s={s} />
        </div>
        <Field name="termsText" label="เงื่อนไขการใช้งาน" textarea s={s} />
      </section>

      {actionData && "error" in actionData && <Alert kind="error">{actionData.error}</Alert>}
      {actionData && "ok" in actionData && <Alert kind="success">{actionData.ok}</Alert>}
      {canEdit ? <div className="sticky bottom-20 md:bottom-4">
        <button className="btn-primary w-full shadow-lg" disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึกการตั้งค่า"}</button>
      </div> : <Alert kind="info">คุณดูได้อย่างเดียว ไม่มีสิทธิ์แก้ไข</Alert>}
    </Form>
  );
}
