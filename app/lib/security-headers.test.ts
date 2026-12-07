import { describe, expect, it } from "vitest";
import { CSP, withSecurityHeaders } from "./security-headers";

const req = (path: string) => new Request(`https://shop.test${path}`);
const html = (headers: Record<string, string> = {}) => new Response("<p>hi</p>", { headers: { "Content-Type": "text/html; charset=utf-8", ...headers } });

describe("withSecurityHeaders", () => {
  it("adds anti-clickjacking, nosniff and CSP to HTML pages", () => {
    const h = withSecurityHeaders(req("/"), html()).headers;
    expect(h.get("X-Frame-Options")).toBe("DENY");
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
    expect(h.get("Content-Security-Policy")).toBe(CSP);
    expect(CSP).toContain("frame-ancestors 'none'");
    expect(h.get("Cache-Control")).toBeNull(); // หน้าร้านไม่บังคับ no-store
  });

  it("uses only frame-ancestors in dev", () => {
    expect(withSecurityHeaders(req("/"), html(), { dev: true }).headers.get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
  });

  it("does not add CSP to images but still adds nosniff", () => {
    const h = withSecurityHeaders(req("/img/a.png"), new Response("x", { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" } })).headers;
    expect(h.get("Content-Security-Policy")).toBeNull();
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
    expect(h.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
  });

  it("forces no-store on every admin path, keeps route values elsewhere", () => {
    expect(withSecurityHeaders(req("/admin/orders/5"), html()).headers.get("Cache-Control")).toBe("private, no-store");
    expect(withSecurityHeaders(req("/admin/slip/1/a.jpg"), new Response("x", { headers: { "Cache-Control": "private, max-age=300" } })).headers.get("Cache-Control")).toBe("private, no-store");
    expect(withSecurityHeaders(req("/administrator"), html()).headers.get("Cache-Control")).toBeNull();
    expect(withSecurityHeaders(req("/account"), html({ "Referrer-Policy": "no-referrer" })).headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  it("keeps status, redirects and body", async () => {
    const r = withSecurityHeaders(req("/x"), new Response(null, { status: 302, headers: { Location: "/y" } }));
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe("/y");
    expect(await withSecurityHeaders(req("/"), html()).text()).toBe("<p>hi</p>");
  });
});
