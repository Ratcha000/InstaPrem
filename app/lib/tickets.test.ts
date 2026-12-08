import { describe, expect, it } from "vitest";
import { parseIdToken, pkceChallenge } from "./google-oauth.server";
import { returnTo, safeNext } from "./safe-next";
import { closeStatusFor, isClosed, isTicketResolution, isTicketTopic, parseImages, ticketIdFromImageKey, ticketStep } from "./tickets";

describe("tickets", () => {
  it("close status follows resolution", () => {
    expect(closeStatusFor("fixed")).toBe("resolved");
    expect(closeStatusFor("replaced")).toBe("resolved");
    expect(closeStatusFor("refunded")).toBe("resolved");
    expect(closeStatusFor("rejected")).toBe("rejected");
  });
  it("closed / step", () => {
    expect(isClosed("open")).toBe(false);
    expect(isClosed("in_progress")).toBe(false);
    expect(isClosed("resolved")).toBe(true);
    expect(isClosed("rejected")).toBe(true);
    expect([ticketStep("open"), ticketStep("in_progress"), ticketStep("resolved"), ticketStep("rejected")]).toEqual([0, 1, 2, 2]);
  });
  it("validates topic / resolution input", () => {
    expect(isTicketTopic("login_failed")).toBe(true);
    expect(isTicketTopic("toString")).toBe(false);
    expect(isTicketTopic(null)).toBe(false);
    expect(isTicketResolution("refunded")).toBe(true);
    expect(isTicketResolution("hack")).toBe(false);
  });
  it("parses image list safely", () => {
    expect(parseImages('["a","b",1,"c","d"]')).toEqual(["a", "b", "c"]);
    expect(parseImages("not json")).toEqual([]);
    expect(parseImages('{"a":1}')).toEqual([]);
  });
  it("only accepts ticket image keys", () => {
    expect(ticketIdFromImageKey("tickets/12/0f8e-11aa.webp")).toBe(12);
    expect(ticketIdFromImageKey("slips/12/x.webp")).toBeNull();
    expect(ticketIdFromImageKey("tickets/12/../slips/1.webp")).toBeNull();
    expect(ticketIdFromImageKey("tickets/abc/x.webp")).toBeNull();
    expect(ticketIdFromImageKey(undefined)).toBeNull();
  });
});

describe("safeNext", () => {
  it("allows internal paths only", () => {
    expect(safeNext("/checkout?buy=3")).toBe("/checkout?buy=3");
    expect(safeNext("//evil.com")).toBe("/account");
    expect(safeNext("/\\evil.com")).toBe("/account");
    expect(safeNext("https://evil.com")).toBe("/account");
    expect(safeNext(null, "/")).toBe("/");
  });
  it("turns background data URLs back into page URLs", () => {
    expect(safeNext("/account.data?_routes=routes%2Faccount%2Flayout%2Croutes%2Faccount%2Fhome")).toBe("/account");
    expect(safeNext("/account/tickets.data")).toBe("/account/tickets");
    expect(safeNext("/products.data?cat=netflix&_routes=x")).toBe("/products?cat=netflix");
    expect(safeNext("/_root.data")).toBe("/");
    expect(safeNext("/account?tab=1")).toBe("/account?tab=1");
  });
});

describe("returnTo", () => {
  it("uses the page URL, not the data request URL", () => {
    expect(returnTo(new Request("https://shop.test/account.data?_routes=routes%2Faccount%2Fhome"))).toBe("/account");
    expect(returnTo(new Request("https://shop.test/order/abc.data?x=1"))).toBe("/order/abc?x=1");
    expect(returnTo(new Request("https://shop.test/checkout?buy=3"))).toBe("/checkout?buy=3");
    expect(returnTo(new Request("https://shop.test/_root.data"))).toBe("/");
  });
});

describe("google oauth", () => {
  it("PKCE S256 matches RFC 7636 example", async () => {
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  const now = 1_800_000_000_000;
  const token = (claims: Record<string, unknown>) => {
    const b64 = (o: unknown) => {
      let bin = "";
      for (const byte of new TextEncoder().encode(JSON.stringify(o))) bin += String.fromCharCode(byte);
      return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    return `${b64({ alg: "RS256" })}.${b64(claims)}.sig`;
  };
  const ok = {
    aud: "client-1",
    iss: "https://accounts.google.com",
    exp: now / 1000 + 600,
    sub: "1234",
    email: "Someone@Gmail.com",
    email_verified: true,
    name: "สมชาย ใจดี",
    picture: "https://lh3.googleusercontent.com/a/x",
  };

  it("accepts a valid token and normalizes email (UTF-8 name)", () => {
    expect(parseIdToken(token(ok), "client-1", now)).toEqual({
      sub: "1234",
      email: "someone@gmail.com",
      name: "สมชาย ใจดี",
      picture: "https://lh3.googleusercontent.com/a/x",
    });
  });
  it("rejects wrong audience, issuer, expired or unverified email", () => {
    expect(parseIdToken(token(ok), "other-client", now)).toBeNull();
    expect(parseIdToken(token({ ...ok, iss: "https://evil.com" }), "client-1", now)).toBeNull();
    expect(parseIdToken(token({ ...ok, exp: now / 1000 - 1 }), "client-1", now)).toBeNull();
    expect(parseIdToken(token({ ...ok, email_verified: false }), "client-1", now)).toBeNull();
    expect(parseIdToken("garbage", "client-1", now)).toBeNull();
  });
});
