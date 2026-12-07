import { env } from "cloudflare:workers";

type Mail = { to: string; subject: string; html: string; text: string };

/** ส่งอีเมลผ่าน Resend · ถ้าไม่ได้ตั้ง RESEND_API_KEY จะพิมพ์ลง console แทน (โหมดพัฒนา) */
export async function sendEmail(mail: Mail): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.log(`\n[DEV EMAIL] to=${mail.to}\nsubject: ${mail.subject}\n${mail.text}\n`);
    return true;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, ...mail }),
    });
    if (!res.ok) console.error("Resend error", res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.error("Resend fetch failed", e);
    return false;
  }
}

function layout(shopName: string, body: string) {
  return `<div style="font-family:sans-serif;max-width:480px;margin:auto;padding:24px;color:#1f2937">
<h2 style="color:#6d28d9;margin:0 0 16px">${escapeHtml(shopName)}</h2>${body}
<p style="color:#9ca3af;font-size:12px;margin-top:32px">อีเมลนี้ส่งอัตโนมัติ กรุณาอย่าตอบกลับ</p></div>`;
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function otpEmail(shopName: string, to: string, code: string, purpose: string): Mail {
  return {
    to,
    subject: `รหัสยืนยัน ${code} — ${shopName}`,
    text: `รหัสยืนยันสำหรับ${purpose}คือ ${code} (ใช้ได้ 10 นาที)`,
    html: layout(
      shopName,
      `<p>รหัสยืนยันสำหรับ${escapeHtml(purpose)}</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:8px">${code}</p>
<p>รหัสใช้ได้ 10 นาที หากคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร</p>`,
    ),
  };
}

export function orderPaidEmail(shopName: string, to: string, code: string, url: string): Mail {
  return {
    to,
    subject: `ชำระเงินสำเร็จ คำสั่งซื้อ ${code} — ${shopName}`,
    text: `ชำระเงินคำสั่งซื้อ ${code} สำเร็จ ดูรหัสสินค้าได้ที่ ${url}`,
    html: layout(
      shopName,
      `<p>ชำระเงินคำสั่งซื้อ <b>${code}</b> สำเร็จแล้ว</p>
<p><a href="${url}" style="display:inline-block;background:#6d28d9;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">ดูรหัสสินค้า</a></p>
<p style="font-size:13px;color:#6b7280">เก็บลิงก์นี้ไว้เป็นความลับ ผู้ที่มีลิงก์จะเห็นรหัสของคุณ</p>`,
    ),
  };
}

export function ticketUpdateEmail(shopName: string, to: string, ticketCode: string, url: string, summary: string): Mail {
  return {
    to,
    subject: `อัปเดตเรื่องแจ้งปัญหา ${ticketCode} — ${shopName}`,
    text: `เรื่องแจ้งปัญหา ${ticketCode} มีความคืบหน้า: ${summary}\nดูรายละเอียดได้ที่ ${url}`,
    html: layout(
      shopName,
      `<p>เรื่องแจ้งปัญหา <b>${escapeHtml(ticketCode)}</b> มีความคืบหน้า</p>
<p style="background:#f5f3ff;padding:12px;border-radius:8px">${escapeHtml(summary)}</p>
<p><a href="${url}" style="display:inline-block;background:#6d28d9;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">ดูรายละเอียด</a></p>`,
    ),
  };
}

export function adminInviteEmail(shopName: string, to: string, url: string, reset = false): Mail {
  const title = reset ? "ตั้งรหัสผ่านใหม่" : "คุณได้รับเชิญเป็นผู้ดูแลร้าน";
  return {
    to,
    subject: `${title} — ${shopName}`,
    text: `${title}\nตั้งรหัสผ่านได้ที่ ${url} (ลิงก์ใช้ได้ 72 ชั่วโมง)`,
    html: layout(
      shopName,
      `<p>${title}</p>
<p><a href="${url}" style="display:inline-block;background:#6d28d9;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">ตั้งรหัสผ่าน</a></p>
<p style="font-size:13px;color:#6b7280">ลิงก์ใช้ได้ 72 ชั่วโมง หากคุณไม่ได้คาดว่าจะได้รับอีเมลนี้ ไม่ต้องทำอะไร</p>`,
    ),
  };
}
