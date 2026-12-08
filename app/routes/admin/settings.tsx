import { useRef, useState } from "react";
import { Form, useNavigation } from "react-router";
import type { Route } from "./+types/settings";
import { renderSVG } from "uqr";
import { audit, diff } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";
import { can } from "~/lib/permissions";
import { promptPayPayload } from "~/lib/promptpay";
import { DEFAULT_SETTINGS, getSettings, saveSettings, type ShopSettings } from "~/lib/settings.server";
import { Alert } from "~/components/ui";
import { COPY_FIELDS, DEFAULT_COPY_ITEM, credentialText, type CopyItem } from "~/lib/credential-text";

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
  copyHeader: 3000,
  copyItem: 3000,
  copyFooter: 3000,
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

      <CopyTemplateEditor s={s} />

      {actionData && "error" in actionData && <Alert kind="error">{actionData.error}</Alert>}
      {actionData && "ok" in actionData && <Alert kind="success">{actionData.ok}</Alert>}
      {canEdit ? <div className="sticky bottom-20 md:bottom-4">
        <button className="btn-primary w-full shadow-lg" disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึกการตั้งค่า"}</button>
      </div> : <Alert kind="info">คุณดูได้อย่างเดียว ไม่มีสิทธิ์แก้ไข</Alert>}
    </Form>
  );
}

/* ---------------- ข้อความตอนลูกค้ากด "คัดลอกทั้งหมด" ---------------- */

const DAY = 86_400_000;
const SAMPLE: CopyItem[] = [
  {
    productName: "YouTube Premium 1 เดือน",
    categoryName: "YouTube",
    expiresAt: Date.now() + 30 * DAY,
    credential: { email: "sample1@gmail.com", password: "Yt#2026", profile: "จอ 1", pin: "1234" },
  },
  {
    productName: "Netflix 4K 1 เดือน",
    categoryName: "Netflix",
    expiresAt: Date.now() + 31 * DAY,
    credential: { email: "sample2@gmail.com", password: "Nf@5566", profile: "โปรไฟล์ 3" },
  },
];

const PARTS = [
  ["copyHeader", "ด้านบน", "สวัสดีคุณ {ลูกค้า} 💖"],
  ["copyItem", "แต่ละชิ้น", DEFAULT_COPY_ITEM],
  ["copyFooter", "ด้านล่าง", "ขอบคุณที่ใช้บริการค่ะ 🙏"],
] as const;
type Part = (typeof PARTS)[number][0];

function CopyTemplateEditor({ s }: { s: ShopSettings }) {
  const [v, setV] = useState<Record<Part, string>>({ copyHeader: s.copyHeader, copyItem: s.copyItem, copyFooter: s.copyFooter });
  const [part, setPart] = useState<Part>("copyItem");
  const refs = useRef<Partial<Record<Part, HTMLTextAreaElement | null>>>({});
  const preview = credentialText(SAMPLE, { header: v.copyHeader, item: v.copyItem, footer: v.copyFooter }, {
    customerName: "สมใจ",
    orderCode: "OD-7K2M9QXA",
    shopName: s.shopName,
    contactLine: s.contactLine || "LINE: @myshop",
  });

  /** ใส่ {คำ} ตรงตำแหน่งเคอร์เซอร์ */
  function insert(tag: string) {
    const el = refs.current[part];
    const text = `{${tag}}`;
    const cur = v[part];
    const start = el?.selectionStart ?? cur.length;
    const end = el?.selectionEnd ?? cur.length;
    setV({ ...v, [part]: cur.slice(0, start) + text + cur.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  }

  return (
    <section className="card space-y-3 p-4">
      <h2 className="font-semibold">ข้อความ “คัดลอกทั้งหมด”</h2>

      <div className="grid grid-cols-3 rounded-xl bg-slate-100 p-1 text-sm" role="tablist">
        {PARTS.map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={part === k}
            onClick={() => setPart(k)}
            className={`min-h-9 rounded-lg px-2 font-medium transition ${part === k ? "bg-white text-brand-700 shadow-sm" : "text-slate-500"}`}
          >
            {l}
            {k !== "copyItem" && v[k].trim() && <span className="ml-1 text-emerald-600">•</span>}
          </button>
        ))}
      </div>

      {PARTS.map(([k, , example]) => (
        <div key={k} className={part === k ? "" : "hidden"}>
          <textarea
            ref={(el) => {
              refs.current[k] = el;
            }}
            name={k}
            rows={k === "copyItem" ? 8 : 6}
            maxLength={TEXT_MAX[k]}
            value={v[k]}
            onChange={(e) => setV({ ...v, [k]: e.target.value })}
            placeholder={example}
            className="input text-sm"
          />
          {k === "copyItem" && v[k] !== DEFAULT_COPY_ITEM && (
            <button type="button" className="mt-1 text-xs text-brand-700" onClick={() => setV({ ...v, copyItem: DEFAULT_COPY_ITEM })}>
              ↺ คืนค่าเริ่มต้น
            </button>
          )}
        </div>
      ))}

      <div className="flex flex-wrap gap-1.5">
          {COPY_FIELDS.filter(([, , itemOnly]) => !itemOnly || part === "copyItem").map(([tag, desc]) => (
            <button
              key={tag}
              type="button"
              title={desc}
              onClick={() => insert(tag)}
              className="min-h-8 rounded-lg border border-brand-200 bg-brand-50 px-2.5 text-xs font-medium text-brand-700 active:scale-95"
            >
              + {tag}
            </button>
          ))}
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-slate-500">ตัวอย่าง</p>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl border bg-slate-50 p-3 font-sans text-sm text-slate-700">{preview}</pre>
      </div>
    </section>
  );
}
