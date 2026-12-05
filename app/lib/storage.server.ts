import { env } from "cloudflare:workers";

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export async function putImage(prefix: string, file: File, maxBytes: number): Promise<string> {
  if (!ALLOWED.has(file.type)) throw new Error("รองรับเฉพาะไฟล์ JPG, PNG, WebP");
  if (file.size > maxBytes) throw new Error(`ไฟล์ใหญ่เกิน ${Math.round(maxBytes / 1024 / 1024)} MB`);
  const ext = file.type.split("/")[1].replace("jpeg", "jpg");
  const key = `${prefix}/${crypto.randomUUID()}.${ext}`;
  await env.BUCKET.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type },
  });
  return key;
}

export async function getObject(key: string) {
  return env.BUCKET.get(key);
}

export async function deleteObject(key: string | null | undefined) {
  if (key) await env.BUCKET.delete(key);
}
