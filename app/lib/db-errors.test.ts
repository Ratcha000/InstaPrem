import { describe, expect, it } from "vitest";
import { isUniqueError } from "./db-errors";

describe("isUniqueError", () => {
  const d1 = new Error("D1_ERROR: UNIQUE constraint failed: payments.trans_ref: SQLITE_CONSTRAINT");

  it("จับ error ของ D1 ตรง ๆ", () => expect(isUniqueError(d1)).toBe(true));

  it("จับ error ที่ Drizzle ห่อไว้ใน cause (กรณีที่เคยพลาด)", () => {
    const wrapped = new Error('Failed query: insert into "payments" ... params: ...', { cause: d1 });
    expect(String(wrapped).includes("UNIQUE")).toBe(false); // วิธีเดิมจับไม่ได้
    expect(isUniqueError(wrapped)).toBe(true);
    expect(isUniqueError(new Error("outer", { cause: wrapped }))).toBe(true);
  });

  it("ไม่จับ error อื่น / ค่าแปลก ๆ", () => {
    expect(isUniqueError(new Error("NOT NULL constraint failed: products.name"))).toBe(false);
    expect(isUniqueError(new Error("Failed query", { cause: new Error("network") }))).toBe(false);
    expect(isUniqueError(null)).toBe(false);
    expect(isUniqueError(undefined)).toBe(false);
    expect(isUniqueError("UNIQUE constraint failed: x")).toBe(true);
  });

  it("ไม่วนไม่จบเมื่อ cause ชี้กลับหาตัวเอง", () => {
    const a = new Error("a") as Error & { cause?: unknown };
    a.cause = a;
    expect(isUniqueError(a)).toBe(false);
  });
});
