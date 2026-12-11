import { env } from "cloudflare:workers";
import { addStorageUsage, assertStorageQuota } from "./control.server";

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/**
 * @param opts.enforceQuota เช็คลิมิตพื้นที่ของแพ็กเกจก่อนอัป — ใช้กับรูปที่ร้านอัปเอง (สินค้า/หมวดหมู่)
 *   ไม่ใช้กับสลิป/รูปของลูกค้า เพื่อไม่ให้การขายสะดุด
 */
export async function putImage(
  prefix: string,
  file: File,
  maxBytes: number,
  opts: { enforceQuota?: boolean } = {},
): Promise<string> {
  if (!ALLOWED.has(file.type)) throw new Error("รองรับเฉพาะไฟล์ JPG, PNG, WebP");
  if (file.size > maxBytes) throw new Error(`ไฟล์ใหญ่เกิน ${Math.round(maxBytes / 1024 / 1024)} MB`);
  if (opts.enforceQuota) await assertStorageQuota(file.size);
  const ext = file.type.split("/")[1].replace("jpeg", "jpg");
  const key = `${prefix}/${crypto.randomUUID()}.${ext}`;
  await env.BUCKET.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type },
  });
  await addStorageUsage(file.size, 1);
  return key;
}

export async function getObject(key: string) {
  return env.BUCKET.get(key);
}

export async function deleteObject(key: string | null | undefined) {
  if (!key) return;
  const head = await env.BUCKET.head(key);
  await env.BUCKET.delete(key);
  if (head) await addStorageUsage(-head.size, -1);
}
