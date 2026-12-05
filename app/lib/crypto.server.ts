import { env } from "cloudflare:workers";

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // ไม่มี 0/O/1/I
export function randomCode(len: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}
export function randomToken(bytes = 24): string {
  return b64(crypto.getRandomValues(new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
export function randomDigits(len: number): string {
  const bytes = crypto.getRandomValues(new Uint32Array(len));
  return Array.from(bytes, (b) => String(b % 10)).join("");
}

export async function sha256(input: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(input));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---------- เข้ารหัสข้อมูลรหัสบัญชี (AES-256-GCM) ---------- */
let aesKey: Promise<CryptoKey> | undefined;
function getKey() {
  if (!env.ENCRYPTION_KEY) throw new Error("ENCRYPTION_KEY is not set");
  aesKey ??= crypto.subtle.importKey("raw", unb64(env.ENCRYPTION_KEY), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return aesKey;
}

export async function encryptJson(data: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await getKey(),
    enc.encode(JSON.stringify(data)),
  );
  return `v1.${b64(iv)}.${b64(ct)}`;
}

export async function decryptJson<T>(payload: string): Promise<T> {
  const [v, iv, ct] = payload.split(".");
  if (v !== "v1") throw new Error("Unknown payload version");
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(iv) },
    await getKey(),
    unb64(ct),
  );
  return JSON.parse(dec.decode(pt)) as T;
}

/* ---------- รหัสผ่าน admin (PBKDF2-SHA256) ---------- */
const PBKDF2_ITER = 100_000; // สูงสุดที่ Workers รองรับ

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITER);
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, iter, salt, hash] = stored.split("$");
  if (algo !== "pbkdf2") return false;
  const test = new Uint8Array(await pbkdf2(password, unb64(salt), Number(iter)));
  const expected = unb64(hash);
  if (test.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < test.length; i++) diff |= test[i] ^ expected[i];
  return diff === 0;
}

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
}
