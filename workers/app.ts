import { createRequestHandler } from "react-router";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request) {
    return requestHandler(request);
  },
  /** Cron ทุก 5 นาที: ยกเลิกออเดอร์ค้างจ่าย + คืนสต็อก */
  async scheduled(_controller, _env, ctx) {
    const { expireOrders } = await import("../app/lib/orders.server");
    ctx.waitUntil(
      expireOrders().then((n) => {
        if (n) console.log(`expired ${n} orders`);
      }),
    );
  },
} satisfies ExportedHandler<Env>;
