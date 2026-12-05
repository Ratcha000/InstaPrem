import { getDb, schema } from "~/db/client.server";
import type { AdminUser } from "./auth.server";
import { clientIp } from "./rate-limit.server";

type AuditInput = {
  action: string;
  entity: string;
  entityId?: string | number | null;
  summary: string;
  before?: unknown;
  after?: unknown;
};

const SECRET_KEYS = /password|payload|secret|token|hash/i;

function clean(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  return JSON.stringify(v, (k, val) => (k && SECRET_KEYS.test(k) ? "[ซ่อน]" : val)).slice(0, 8000);
}

/** เก็บเฉพาะฟิลด์ที่เปลี่ยน เพื่อให้อ่านง่าย */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    if (k === "updatedAt") continue;
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      b[k] = before[k];
      a[k] = after[k];
    }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}

/** บันทึกประวัติการแก้ไข (ไม่โยน error — ห้ามทำให้งานหลักล้ม) */
export async function audit(admin: Pick<AdminUser, "id" | "email"> | null, request: Request, input: AuditInput) {
  try {
    await getDb()
      .insert(schema.auditLogs)
      .values({
        adminId: admin?.id ?? null,
        adminEmail: admin?.email ?? "-",
        action: input.action,
        entity: input.entity,
        entityId: input.entityId == null ? null : String(input.entityId),
        summary: input.summary.slice(0, 500),
        before: clean(input.before),
        after: clean(input.after),
        ip: clientIp(request),
      });
  } catch (e) {
    console.error("audit failed", e);
  }
}
