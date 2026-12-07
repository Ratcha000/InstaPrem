import { env } from "cloudflare:workers";
import { createCookie } from "react-router";
import { randomToken } from "./crypto.server";
import type { GoogleProfile } from "./customer.server";

/**
 * Sign in with Google — OAuth 2.0 Authorization Code + PKCE (ไม่ใช้ library)
 * ตั้งค่า GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (ดู SETUP.md)
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = ["accounts.google.com", "https://accounts.google.com"];

type GoogleEnv = { GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string };
function config() {
  const e = env as unknown as GoogleEnv;
  return e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
    ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET }
    : null;
}

export function googleEnabled(): boolean {
  return config() !== null;
}

/** เก็บ state + code_verifier ระหว่างไป-กลับ Google (อายุ 10 นาที) */
const flowCookie = () =>
  createCookie("__g_oauth", {
    httpOnly: true,
    sameSite: "lax",
    secure: !import.meta.env.DEV,
    path: "/auth/google",
    maxAge: 600,
    secrets: [env.SESSION_SECRET],
  });

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function pkceChallenge(verifier: string): Promise<string> {
  return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
}

function redirectUri(request: Request) {
  return `${new URL(request.url).origin}/auth/google/callback`;
}

/** สร้าง URL ไปหน้า login ของ Google + cookie สำหรับตรวจตอนกลับมา */
export async function startGoogleLogin(request: Request, next: string) {
  const cfg = config();
  if (!cfg) return null;
  const state = randomToken(24);
  const verifier = randomToken(48);
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri(request),
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  const cookie = await flowCookie().serialize({ state, verifier, next });
  return { url: url.toString(), cookie };
}

export function clearGoogleFlow() {
  return flowCookie().serialize("", { maxAge: 0 });
}

/** ตรวจ claim ของ id_token ที่ได้มาจาก token endpoint ของ Google โดยตรง (ผ่าน TLS จึงไม่ต้องตรวจลายเซ็น) */
export function parseIdToken(idToken: string, clientId: string, now = Date.now()): GoogleProfile | null {
  try {
    const part = idToken.split(".")[1];
    const bin = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    const p = JSON.parse(json) as Record<string, unknown>;
    if (p.aud !== clientId || !ISSUERS.includes(String(p.iss))) return null;
    if (typeof p.exp !== "number" || p.exp * 1000 < now) return null;
    if (p.email_verified !== true || typeof p.email !== "string" || typeof p.sub !== "string") return null;
    return {
      sub: p.sub,
      email: p.email.toLowerCase(),
      name: typeof p.name === "string" ? p.name.slice(0, 60) : "",
      picture: typeof p.picture === "string" && p.picture.startsWith("https://") ? p.picture : null,
    };
  } catch {
    return null;
  }
}

/** ตอน Google ส่งกลับมา: ตรวจ state → แลก code เป็น token → คืนข้อมูลผู้ใช้ */
export async function finishGoogleLogin(
  request: Request,
): Promise<{ profile: GoogleProfile; next: string } | { error: string }> {
  const cfg = config();
  if (!cfg) return { error: "ยังไม่ได้ตั้งค่า Google Login" };
  const url = new URL(request.url);
  const flow = await flowCookie().parse(request.headers.get("Cookie"));
  const next = typeof flow?.next === "string" ? flow.next : "/account";
  if (url.searchParams.get("error")) return { error: "ยกเลิกการเข้าสู่ระบบด้วย Google" };
  const code = url.searchParams.get("code");
  if (!flow || typeof flow.state !== "string" || !code || url.searchParams.get("state") !== flow.state) {
    return { error: "หมดเวลาเข้าสู่ระบบ กรุณาลองใหม่" };
  }
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: redirectUri(request),
      grant_type: "authorization_code",
      code_verifier: flow.verifier,
    }),
  });
  if (!res.ok) {
    console.error("Google token error", res.status, await res.text());
    return { error: "เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองใหม่" };
  }
  const body = (await res.json()) as { id_token?: string };
  const profile = body.id_token ? parseIdToken(body.id_token, cfg.clientId) : null;
  if (!profile) return { error: "บัญชี Google นี้ยังไม่ยืนยันอีเมล" };
  return { profile, next };
}
