/**
 * Worker กลาง (control) — ถือ key ตรวจสลิป, คุมโควตา, รวมยอดใช้งานของทุกร้าน
 *   /api/*    แอปร้านเรียก (Bearer SHOP_API_KEY) — ดู shared/control-api.ts
 *   /admin/*  แดชบอร์ดผู้ดูแลระบบ
 */
import { handleAdmin } from "./admin";
import { handleApi } from "./api";
import type { ControlEnv } from "./env";

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    try {
      if (path.startsWith("/api/")) return await handleApi(request, env, path);
      if (path === "/admin" || path.startsWith("/admin/")) return await handleAdmin(request, env, path);
      if (path === "/") return Response.redirect(new URL("/admin", request.url).toString(), 302);
      return new Response("Not found", { status: 404 });
    } catch (e) {
      console.error(e);
      return new Response(JSON.stringify({ ok: false, error: "internal", message: "ระบบกลางขัดข้อง" }), {
        status: 500,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }
  },
} satisfies ExportedHandler<ControlEnv>;
