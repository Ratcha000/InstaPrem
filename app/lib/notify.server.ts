import { env } from "cloudflare:workers";

/** แจ้งเตือน admin ผ่าน Telegram / Discord (ไม่บังคับ, ล้มเหลวได้โดยไม่กระทบออเดอร์) */
export async function notifyAdmin(message: string): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    jobs.push(
      fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: message }),
      }),
    );
  }
  if (env.DISCORD_WEBHOOK_URL) {
    jobs.push(
      fetch(env.DISCORD_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: message }),
      }),
    );
  }
  if (!jobs.length) console.log(`[ADMIN] ${message}`);
  await Promise.allSettled(jobs);
}
