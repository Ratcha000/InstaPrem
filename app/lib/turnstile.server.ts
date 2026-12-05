import { env } from "cloudflare:workers";

export async function verifyTurnstile(token: string | null, ip: string): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) return true; // ยังไม่ได้ตั้งค่า → ข้าม (เฉพาะตอนพัฒนา)
  if (!token) return false;
  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET_KEY);
  body.append("response", token);
  body.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
    });
    const data = (await res.json()) as { success: boolean };
    return data.success;
  } catch {
    return false;
  }
}
