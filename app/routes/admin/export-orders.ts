import type { Route } from "./+types/export-orders";
import { rawDb } from "~/db/client.server";
import { audit } from "~/lib/audit.server";
import { requireAdmin } from "~/lib/auth.server";

function csvCell(v: unknown) {
  const s = v == null ? "" : String(v);
  // กัน CSV injection ใน Excel
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** ส่งออกออเดอร์เป็น CSV (เปิดใน Excel ได้ ภาษาไทยไม่เพี้ยน) ?from=2026-12-01&to=2026-12-31&status=paid */
export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request, "finance:view");
  const sp = new URL(request.url).searchParams;
  const toMs = (d: string | null, end = false) => {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    return Date.parse(`${d}T00:00:00+07:00`) + (end ? 86400_000 : 0);
  };
  const from = toMs(sp.get("from")) ?? 0;
  const to = toMs(sp.get("to"), true) ?? Date.now() + 86400_000;
  const status = sp.get("status");

  const { results } = await rawDb()
    .prepare(
      `SELECT o.code, o.email, o.status, o.total, o.created_at, o.paid_at,
              GROUP_CONCAT(oi.product_name || ' x' || oi.qty, '; ') AS items
       FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
       WHERE o.created_at >= ? AND o.created_at < ? ${status ? "AND o.status = ?" : ""}
       GROUP BY o.id ORDER BY o.id DESC LIMIT 50000`,
    )
    .bind(from, to, ...(status ? [status] : []))
    .all<Record<string, unknown>>();

  const fmt = (ms: unknown) =>
    typeof ms === "number" ? new Date(ms).toLocaleString("sv-SE", { timeZone: "Asia/Bangkok" }) : "";
  const header = ["เลขออเดอร์", "อีเมล", "สถานะ", "ยอด (บาท)", "สินค้า", "สร้างเมื่อ", "ชำระเมื่อ"];
  const lines = results.map((r) =>
    [r.code, r.email, r.status, ((r.total as number) / 100).toFixed(2), r.items, fmt(r.created_at), fmt(r.paid_at)].map(csvCell).join(","),
  );
  await audit(admin, request, { action: "export", entity: "order", summary: `ส่งออกออเดอร์ CSV ${results.length} รายการ` });
  return new Response("﻿" + [header.join(","), ...lines].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
