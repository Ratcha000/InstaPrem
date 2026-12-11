/** D1 จำลองด้วย node:sqlite สำหรับ unit test (รองรับเฉพาะเมธอดที่ control ใช้) */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export function testD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0000_init.sql", import.meta.url), "utf8"));

  const statement = (sql: string, args: SQLInputValue[] = []) => ({
    bind: (...a: unknown[]) => statement(sql, a.map((v) => (v === undefined ? null : v)) as SQLInputValue[]),
    first: async () => (db.prepare(sql).get(...args) as unknown) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args), success: true, meta: {} }),
    run: async () => {
      const r = db.prepare(sql).run(...args);
      return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
  });

  return {
    prepare: (sql: string) => statement(sql),
    batch: async (stmts: { run: () => Promise<unknown> }[]) => Promise.all(stmts.map((s) => s.run())),
  } as unknown as D1Database;
}
