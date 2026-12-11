import { createRequestHandler } from "react-router";
import { withSecurityHeaders } from "../app/lib/security-headers";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request) {
    const response = await requestHandler(request);
    return withSecurityHeaders(request, response, { dev: import.meta.env.DEV });
  },
  /**
   * Cron ทุก 5 นาที:
   * - ยกเลิกออเดอร์ค้างจ่าย + คืนสต็อก
   * - ส่งยอดใช้พื้นที่ไปให้ Worker กลาง (วันละครั้งตอนตี 3 เวลาไทย นับขนาดจริงทั้ง bucket ใหม่)
   */
  async scheduled(controller, _env, ctx) {
    const { expireOrders } = await import("../app/lib/orders.server");
    ctx.waitUntil(
      expireOrders().then((n) => {
        if (n) console.log(`expired ${n} orders`);
      }),
    );
    const control = await import("../app/lib/control.server");
    const t = new Date(controller.scheduledTime);
    const daily = t.getUTCHours() === 20 && t.getUTCMinutes() < 5;
    ctx.waitUntil(
      (async () => ((daily || !(await control.storageCounterReady())) ? control.recountStorage() : control.getStorageUsage()))()
        .then((usage) => control.reportStorage(usage))
        .then(() => control.getShopStatus({ fresh: true }))
        .catch((e) => console.error("control sync failed", e)),
    );
  },
} satisfies ExportedHandler<Env>;
