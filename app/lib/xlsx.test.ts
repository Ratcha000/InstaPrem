import { describe, expect, it } from "vitest";
import { buildXlsx, crc32, sheetNames } from "./xlsx";

describe("xlsx", () => {
  it("crc32 matches standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("sanitizes, truncates and dedupes sheet names", () => {
    expect(sheetNames(["Netflix", "netflix", "a/b:c*d?", "", "x".repeat(40)])).toEqual([
      "Netflix",
      "netflix (2)",
      "a b c d",
      "Sheet",
      "x".repeat(31),
    ]);
  });

  it("builds a zip with one worksheet per sheet and escapes text", () => {
    const bytes = buildXlsx([
      { name: "Netflix", header: ["อีเมล"], rows: [["a<b>&\"c\""], [1]] },
      { name: "Disney+", header: ["อีเมล"], rows: [] },
    ]);
    expect(new DataView(bytes.buffer).getUint32(0, true)).toBe(0x04034b50); // PK\x03\x04
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("xl/worksheets/sheet1.xml");
    expect(text).toContain("xl/worksheets/sheet2.xml");
    expect(text).toContain('<sheet name="Disney+" sheetId="2" r:id="rId2"/>');
    expect(text).toContain("a&lt;b&gt;&amp;&quot;c&quot;");
    expect(text).toContain("<v>1</v>");
  });
});
