import { env } from "cloudflare:workers";

export async function loader() {
  const started = Date.now();
  try {
    await env.DB.prepare("SELECT 1").first();
    return Response.json({ ok: true, db: "up", ms: Date.now() - started });
  } catch (e) {
    return Response.json({ ok: false, db: "down", error: String(e) }, { status: 503 });
  }
}
