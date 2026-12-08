import { describe, expect, it } from "vitest";
import { credentialText, fillTemplate } from "./credential-text";

const items = [
  { productName: "YouTube", categoryName: "YT", expiresAt: null, credential: { email: "a@x.com", password: "p1", pin: "1234" } },
  { productName: "Netflix", expiresAt: null, credential: { email: "b@x.com", password: "p2" } },
];

describe("copy template", () => {
  it("drops lines whose placeholders are all empty", () => {
    expect(fillTemplate("อีเมล: {อีเมล}\nPIN: {PIN}\nขอบคุณ", { อีเมล: "a@x.com", PIN: "" })).toBe("อีเมล: a@x.com\nขอบคุณ");
  });
  it("keeps unknown placeholders and lines with some data", () => {
    expect(fillTemplate("{อีเมล} / {PIN} {ไม่รู้จัก}", { อีเมล: "a", PIN: undefined })).toBe("a /  {ไม่รู้จัก}");
  });
  it("uses the default format when there is no template", () => {
    expect(credentialText(items)).toBe("#1 YouTube\nอีเมล: a@x.com\nรหัสผ่าน: p1\nPIN: 1234\n\n#2 Netflix\nอีเมล: b@x.com\nรหัสผ่าน: p2");
  });
  it("renders header, repeated items and footer", () => {
    const out = credentialText(
      items,
      { header: "สวัสดีคุณ {ลูกค้า} 💖\nออเดอร์ {ออเดอร์} ({จำนวน} ชิ้น)", item: "{ลำดับ}. {อีเมล} | {รหัสผ่าน}\nPIN {PIN}", footer: "ติดต่อ {ติดต่อ}\nขอบคุณค่ะ" },
      { customerName: "M", orderCode: "OD-1" },
    );
    expect(out).toBe("สวัสดีคุณ M 💖\nออเดอร์ OD-1 (2 ชิ้น)\n\n1. a@x.com | p1\nPIN 1234\n\n2. b@x.com | p2\n\nขอบคุณค่ะ");
  });
});
