import { describe, expect, it } from "vitest";
import { can, normalizePermissions } from "./permissions";
import { base32Decode, base32Encode, totpCode, verifyTotp } from "./totp";

// RFC 6238 test vector (SHA-1, secret "12345678901234567890")
const SECRET = base32Encode(new TextEncoder().encode("12345678901234567890"));

describe("totp", () => {
  it("base32 round trip", () => {
    expect(SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(new TextDecoder().decode(base32Decode(SECRET))).toBe("12345678901234567890");
  });
  it("matches RFC 6238 vectors (last 6 digits)", async () => {
    expect(await totpCode(SECRET, Math.floor(59 / 30))).toBe("287082");
    expect(await totpCode(SECRET, Math.floor(1111111109 / 30))).toBe("081804");
    expect(await totpCode(SECRET, Math.floor(20000000000 / 30))).toBe("353130");
  });
  it("accepts ±1 step and rejects others", async () => {
    const now = 1111111109_000;
    expect(await verifyTotp(SECRET, "081804", now)).toBe(Math.floor(1111111109 / 30));
    expect(await verifyTotp(SECRET, "081804", now + 30_000)).not.toBeNull();
    expect(await verifyTotp(SECRET, "081804", now + 90_000)).toBeNull();
    expect(await verifyTotp(SECRET, "12345", now)).toBeNull();
  });
});

describe("permissions", () => {
  it("drops unknown and adds view for edit", () => {
    expect(normalizePermissions(["orders:edit", "hack:all", "finance:edit"])).toEqual(["orders:view", "orders:edit"]);
  });
  it("master can everything, admin only granted", () => {
    expect(can({ role: "master", permissions: [] }, "finance:view")).toBe(true);
    expect(can({ role: "admin", permissions: ["orders:view"] }, "orders:view")).toBe(true);
    expect(can({ role: "admin", permissions: ["orders:view"] }, "orders:edit")).toBe(false);
    expect(can({ role: "admin", permissions: ["orders:view"] }, "master")).toBe(false);
  });
});
