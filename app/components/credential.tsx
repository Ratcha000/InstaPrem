import { CopyButton, formatDate } from "~/components/ui";

export type CredentialView = { email?: string; password?: string; profile?: string; pin?: string; note?: string };

/** รหัสบัญชี 1 ชิ้น (ใช้ทั้งหน้าออเดอร์และหน้าสินค้าของฉัน) */
export function CredentialList({
  credential: c,
  screenInfo,
  expiresAt,
}: {
  credential: CredentialView;
  screenInfo?: string | null;
  expiresAt?: number | null;
}) {
  return (
    <dl className="divide-y divide-slate-100">
      <Field label="อีเมล / ชื่อผู้ใช้" value={c.email} />
      <Field label="รหัสผ่าน" value={c.password} />
      <Field label="จอ / โปรไฟล์" value={c.profile ?? screenInfo ?? undefined} />
      <Field label="PIN" value={c.pin} />
      <Field label="วันหมดอายุ" value={expiresAt ? formatDate(expiresAt) : undefined} copy={false} />
      {c.note && (
        <div className="px-4 py-3 text-sm">
          <dt className="text-slate-500">หมายเหตุ</dt>
          <dd className="whitespace-pre-line">{c.note}</dd>
        </div>
      )}
    </dl>
  );
}

function Field({ label, value, copy = true }: { label: string; value?: string; copy?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-slate-500">{label}</dt>
        <dd className="break-all font-mono text-base font-semibold">{value}</dd>
      </div>
      {copy && <CopyButton value={value} />}
    </div>
  );
}
