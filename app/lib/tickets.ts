/** ค่าคงที่และฟังก์ชันล้วนของระบบแจ้งปัญหา (ใช้ได้ทั้ง server และ browser) */

export const TICKET_TOPICS = {
  login_failed: "เข้าสู่ระบบไม่ได้",
  wrong_password: "รหัสผ่านผิด / ถูกเปลี่ยนรหัส",
  screen_full: "จอเต็ม / ถูกแย่งจอ",
  expired_early: "หมดอายุก่อนกำหนด",
  other: "อื่น ๆ",
} as const;
export type TicketTopic = keyof typeof TICKET_TOPICS;

export const TICKET_STATUS = {
  open: { label: "รอเจ้าหน้าที่", cls: "bg-amber-100 text-amber-800" },
  in_progress: { label: "กำลังดำเนินการ", cls: "bg-sky-100 text-sky-800" },
  resolved: { label: "แก้ไขแล้ว", cls: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "ปิดเรื่อง", cls: "bg-slate-200 text-slate-600" },
} as const;
export type TicketStatus = keyof typeof TICKET_STATUS;

export const TICKET_RESOLUTION = {
  fixed: "แก้ไขบัญชีเดิมแล้ว",
  replaced: "เปลี่ยนบัญชีใหม่ให้แล้ว",
  refunded: "คืนเงินแล้ว",
  rejected: "ไม่สามารถดำเนินการได้",
} as const;
export type TicketResolution = keyof typeof TICKET_RESOLUTION;

export const MAX_TICKET_IMAGES = 3;
export const MAX_TICKET_BODY = 2000;
/** แจ้งปัญหาพร้อมกันได้สูงสุดกี่ชิ้นต่อครั้ง */
export const MAX_BULK_ITEMS = 20;

export function isTicketTopic(v: unknown): v is TicketTopic {
  return typeof v === "string" && Object.hasOwn(TICKET_TOPICS, v);
}
export function isTicketResolution(v: unknown): v is TicketResolution {
  return typeof v === "string" && Object.hasOwn(TICKET_RESOLUTION, v);
}

export function isClosed(status: TicketStatus): boolean {
  return status === "resolved" || status === "rejected";
}

/** สถานะเมื่อปิดเรื่องด้วยผลลัพธ์นี้ */
export function closeStatusFor(resolution: TicketResolution): TicketStatus {
  return resolution === "rejected" ? "rejected" : "resolved";
}

/** ขั้นตอนสำหรับแสดง timeline: 0 = เปิดเรื่อง, 1 = กำลังดำเนินการ, 2 = เสร็จสิ้น */
export function ticketStep(status: TicketStatus): 0 | 1 | 2 {
  return status === "open" ? 0 : status === "in_progress" ? 1 : 2;
}

export function parseImages(json: string | null | undefined): string[] {
  try {
    const v = JSON.parse(json ?? "[]");
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string").slice(0, MAX_TICKET_IMAGES) : [];
  } catch {
    return [];
  }
}

/** key รูปต้องอยู่ในรูปแบบ tickets/<ticketId>/<ไฟล์> — คืน ticketId หรือ null */
export function ticketIdFromImageKey(key: string | undefined): number | null {
  const m = /^tickets\/(\d+)\/[\w-]+\.(?:jpg|png|webp|gif)$/.exec(key ?? "");
  return m ? Number(m[1]) : null;
}

