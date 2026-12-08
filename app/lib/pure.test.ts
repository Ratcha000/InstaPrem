import { describe, expect, it } from "vitest";
import { formatBaht, parseBaht } from "./money";
import { crc16, promptPayPayload } from "./promptpay";
import { maskedAccountMatches, nameMatches } from "./slip-match";
import { analyzeStockLines, maskLabel, parseDate, parseStockLines } from "./stock-parse";

describe("money", () => {
  it("parses baht to satang", () => {
    expect(parseBaht("99")).toBe(9900);
    expect(parseBaht("1,299.5")).toBe(129950);
    expect(parseBaht("0.05")).toBe(5);
    expect(parseBaht("abc")).toBeNull();
    expect(parseBaht("1.234")).toBeNull();
  });
  it("formats", () => {
    expect(formatBaht(9900)).toBe("฿99");
    expect(formatBaht(129950)).toBe("฿1,299.50");
  });
});

describe("promptpay", () => {
  it("crc16 ccitt-false check value", () => {
    expect(crc16("123456789")).toBe("29B1");
  });
  it("builds phone payload with amount", () => {
    const p = promptPayPayload("081-234-5678", 9900);
    expect(p).toContain("0113" + "0066812345678");
    expect(p).toContain("540599.00");
    expect(p.startsWith("000201010212")).toBe(true);
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
  });
  it("national id uses tag 02", () => {
    expect(promptPayPayload("1234567890123")).toContain("02131234567890123");
  });
});

describe("slip receiver match", () => {
  it("matches masked bank account", () => {
    expect(maskedAccountMatches("xxx-x-x6789-x", "123-4-56789-0")).toBe(true);
    expect(maskedAccountMatches("xxx-x-x1111-x", "123-4-56789-0")).toBe(false);
  });
  it("matches promptpay phone with country code", () => {
    expect(maskedAccountMatches("xxx-xxx-5678", "0812345678")).toBe(true);
    expect(maskedAccountMatches("xxx-xxx-9999", "0812345678")).toBe(false);
  });
  it("rejects too little information", () => {
    expect(maskedAccountMatches("xxx-x-xxxxx-x", "1234567890")).toBe(false);
  });
  it("matches truncated names", () => {
    expect(nameMatches("นาย ทดสอบ ร", "นาย ทดสอบ ร้านค้า")).toBe(true);
    expect(nameMatches("MR. TEST S", "Test Shop")).toBe(true);
    expect(nameMatches("นาง สมหญิง", "นาย ทดสอบ ร้านค้า")).toBe(false);
  });
});

describe("stock import", () => {
  it("parses pipe, tab and comma lines", () => {
    const { items, errors } = parseStockLines(
      "a@x.com | p1 | จอ 1 | 1234 | 2026-12-31\nb@x.com\tp2\n# comment\nc@x.com,p3,,,,note, more",
      { profile: "จอหลัก" },
      Date.UTC(2026, 0, 1), // ล็อกวันที่ "วันนี้" ไม่ให้เทสพังเมื่อเลยปี 2026
    );
    expect(errors).toEqual([]);
    expect(items).toHaveLength(3);
    expect(items[0].credential).toEqual({ email: "a@x.com", password: "p1", profile: "จอ 1", pin: "1234" });
    expect(items[1].credential.profile).toBe("จอหลัก");
    expect(items[2].credential.note).toBe("note, more");
  });
  it("reports bad dates", () => {
    expect(parseStockLines("a@x.com|p|||32/13/2026", {}).errors).toHaveLength(1);
  });
  it("rejects dates that do not exist instead of rolling over", () => {
    expect(parseDate("31/02/2027")).toBeNull();
    expect(parseDate("2027-02-29")).toBeNull(); // ไม่ใช่ปีอธิกสุรทิน
    expect(parseDate("29/02/2028")).not.toBeNull(); // ปีอธิกสุรทิน
    expect(parseDate("31/04/2027")).toBeNull();
    expect(parseDate("30/04/2570")).toBe(parseDate("2027-04-30"));
  });
  it("rejects expiry dates in the past (line and default)", () => {
    const now = Date.UTC(2027, 5, 15);
    const r = parseStockLines("a@x.com|p|||2027-06-14\nb@x.com|p|||2027-06-15\nc@x.com|p", {}, now);
    expect(r.errors).toEqual([expect.stringContaining("บรรทัด 1: วันหมดอายุ \"2027-06-14\" ผ่านมาแล้ว")]);
    expect(r.items).toHaveLength(2); // วันเดียวกับวันนี้ยังใช้ได้ถึงสิ้นวัน
    const d = parseStockLines("a@x.com|p", { expiresAt: parseDate("2027-01-01") }, now);
    expect(d.errors).toEqual([expect.stringContaining("วันหมดอายุเริ่มต้น ผ่านมาแล้ว")]);
  });
  it("parses buddhist year and end of day in Bangkok", () => {
    expect(parseDate("31/12/2569")).toBe(parseDate("2026-12-31"));
    expect(new Date(parseDate("2026-12-31")!).toISOString()).toBe("2026-12-31T16:59:59.000Z");
  });
  it("masks label", () => {
    expect(maskLabel({ email: "nf1@mail.com", profile: "จอ 1" })).toBe("nf***@mail.com · จอ 1");
  });
});

describe("stock paste warnings", () => {
  const now = Date.UTC(2026, 0, 1);
  it("flags a row that was split by a stray newline", () => {
    const rows = analyzeStockLines("a@x.com | p1 | จอ 1\n1234 | 2026-12-31", {}, now);
    expect(rows[0].warnings).toEqual([]);
    expect(rows[1].warnings).toEqual([expect.stringContaining("ผิดช่อง")]);
  });
  it("flags missing password and duplicates", () => {
    const r = parseStockLines("a@x.com\nb@x.com|p\nB@x.com|q", {}, now);
    expect(r.items).toHaveLength(3);
    expect(r.warnings).toEqual(["บรรทัด 1: ไม่มีรหัสผ่าน", "บรรทัด 3: ซ้ำกับบรรทัด 2"]);
  });
  it("does not warn for different profiles of the same account", () => {
    expect(parseStockLines("a@x.com|p|จอ 1\na@x.com|p|จอ 2", {}, now).warnings).toEqual([]);
  });
});
