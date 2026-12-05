import { rawDb } from "~/db/client.server";

const TZ = 7 * 3600_000; // เวลาไทย
const BKK = "'+7 hours'";
import { TH_MONTH, monthLabel } from "./dates";
export { monthLabel };

function bkkParts(ms = Date.now()) {
  const d = new Date(ms + TZ);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}

export function startOfBkkDay(ms = Date.now()) {
  const { y, m, d } = bkkParts(ms);
  return Date.UTC(y, m, d) - TZ;
}

/** "2026-12" → [start, end) ในเวลาไทย */
export function monthRange(ym: string): [number, number] | null {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  if (mo < 0 || mo > 11) return null;
  return [Date.UTC(y, mo, 1) - TZ, Date.UTC(y, mo + 1, 1) - TZ];
}

export function currentMonth() {
  const { y, m } = bkkParts();
  return `${y}-${String(m + 1).padStart(2, "0")}`;
}

export type Point = { key: string; label: string; total: number; orders: number };

export async function dailySales(days = 30): Promise<Point[]> {
  const start = startOfBkkDay() - (days - 1) * 86400_000;
  const { results } = await rawDb()
    .prepare(
      `SELECT date(paid_at / 1000, 'unixepoch', ${BKK}) AS k, SUM(total) AS total, COUNT(*) AS orders
       FROM orders WHERE status = 'paid' AND paid_at >= ? GROUP BY k`,
    )
    .bind(start)
    .all<{ k: string; total: number; orders: number }>();
  const map = new Map(results.map((r) => [r.k, r]));
  return Array.from({ length: days }, (_, i) => {
    const { y, m, d } = bkkParts(start + i * 86400_000 + TZ / 2);
    const key = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const r = map.get(key);
    return { key, label: `${d} ${TH_MONTH[m]}`, total: r?.total ?? 0, orders: r?.orders ?? 0 };
  });
}

export async function monthlySales(months = 12): Promise<Point[]> {
  const { y, m } = bkkParts();
  const keys = Array.from({ length: months }, (_, i) => {
    const dt = new Date(Date.UTC(y, m - (months - 1 - i), 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  const [start] = monthRange(keys[0])!;
  const { results } = await rawDb()
    .prepare(
      `SELECT strftime('%Y-%m', paid_at / 1000, 'unixepoch', ${BKK}) AS k, SUM(total) AS total, COUNT(*) AS orders
       FROM orders WHERE status = 'paid' AND paid_at >= ? GROUP BY k`,
    )
    .bind(start)
    .all<{ k: string; total: number; orders: number }>();
  const map = new Map(results.map((r) => [r.k, r]));
  return keys.map((key) => ({ key, label: monthLabel(key), total: map.get(key)?.total ?? 0, orders: map.get(key)?.orders ?? 0 }));
}

export async function topProducts(ym: string, limit = 10) {
  const range = monthRange(ym);
  if (!range) return [];
  const { results } = await rawDb()
    .prepare(
      `SELECT oi.product_id AS id, MAX(oi.product_name) AS name, SUM(oi.qty) AS qty, SUM(oi.qty * oi.unit_price) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status = 'paid' AND o.paid_at >= ? AND o.paid_at < ?
       GROUP BY oi.product_id ORDER BY qty DESC, revenue DESC LIMIT ?`,
    )
    .bind(range[0], range[1], limit)
    .all<{ id: number; name: string; qty: number; revenue: number }>();
  return results;
}

/** เดือนที่มียอดขาย (ใหม่ → เก่า) สำหรับตัวเลือก */
export async function salesMonths(): Promise<string[]> {
  const { results } = await rawDb()
    .prepare(
      `SELECT DISTINCT strftime('%Y-%m', paid_at / 1000, 'unixepoch', ${BKK}) AS k FROM orders
       WHERE status = 'paid' ORDER BY k DESC LIMIT 36`,
    )
    .all<{ k: string }>();
  const cur = currentMonth();
  const list = results.map((r) => r.k);
  return list.includes(cur) ? list : [cur, ...list];
}

export async function salesSummary() {
  const day = startOfBkkDay();
  const month = monthRange(currentMonth())![0];
  const row = await rawDb()
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN paid_at >= ?1 THEN total END),0) AS today,
         COUNT(CASE WHEN paid_at >= ?1 THEN 1 END) AS todayOrders,
         COALESCE(SUM(CASE WHEN paid_at >= ?2 THEN total END),0) AS month,
         COUNT(CASE WHEN paid_at >= ?2 THEN 1 END) AS monthOrders
       FROM orders WHERE status = 'paid'`,
    )
    .bind(day, month)
    .first<{ today: number; todayOrders: number; month: number; monthOrders: number }>();
  return row!;
}
