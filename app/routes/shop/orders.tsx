import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/orders";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { createBuyerSession, destroyBuyerSession, getBuyerEmail, normalizeEmail } from "~/lib/auth.server";
import { randomDigits, sha256 } from "~/lib/crypto.server";
import { otpEmail, sendEmail } from "~/lib/email.server";
import { publicConfig } from "~/lib/env.server";
import { formatBaht } from "~/lib/money";
import { ordersByEmail } from "~/lib/orders.server";
import { clientIp, rateLimit } from "~/lib/rate-limit.server";
import { getSettings } from "~/lib/settings.server";
import { verifyTurnstile } from "~/lib/turnstile.server";
import { Alert, StatusBadge, Turnstile, formatDate } from "~/components/ui";

const OTP_TTL = 10 * 60_000;

export async function loader({ request }: Route.LoaderArgs) {
  const email = await getBuyerEmail(request);
  const orders = email ? await ordersByEmail(email) : [];
  return {
    email,
    siteKey: publicConfig().turnstileSiteKey,
    orders: orders.map((o) => ({
      code: o.code,
      token: o.token,
      status: o.status,
      total: o.total,
      createdAt: o.createdAt,
    })),
  };
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

export function meta() {
  return [{ title: "ตรวจสอบคำสั่งซื้อ" }];
}

type ActionResult = { step: "email" | "code"; email?: string; error?: string; sent?: boolean };

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const intent = form.get("intent");
  const ip = clientIp(request);

  if (intent === "logout") {
    return redirect("/orders", { headers: { "Set-Cookie": await destroyBuyerSession() } });
  }

  const email = normalizeEmail(form.get("email"));
  if (!email) return data<ActionResult>({ step: "email", error: "กรุณากรอกอีเมลให้ถูกต้อง" }, { status: 400 });
  const db = getDb();

  if (intent === "send") {
    if (!(await verifyTurnstile(form.get("cf-turnstile-response") as string | null, ip))) {
      return data<ActionResult>({ step: "email", email, error: "ยืนยันว่าไม่ใช่บอทไม่สำเร็จ" }, { status: 400 });
    }
    const okIp = await rateLimit(`otp-ip:${ip}`, 10, 3600);
    const okEmail = await rateLimit(`otp-email:${email}`, 5, 3600);
    if (!okIp || !okEmail) {
      return data<ActionResult>({ step: "email", email, error: "ขอรหัสบ่อยเกินไป กรุณารอ 1 ชั่วโมง" }, { status: 429 });
    }
    // ส่ง OTP เฉพาะอีเมลที่มีคำสั่งซื้อ แต่ตอบเหมือนกันเสมอ (ไม่เปิดเผยว่าอีเมลไหนเคยซื้อ)
    const [hasOrder] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.email, email)).limit(1);
    if (hasOrder) {
      const code = randomDigits(6);
      await db.insert(schema.emailOtps).values({ email, codeHash: await sha256(`${email}:${code}`), expiresAt: Date.now() + OTP_TTL });
      const settings = await getSettings();
      await sendEmail(otpEmail(settings.shopName, email, code));
    }
    return { step: "code", email, sent: true } as ActionResult;
  }

  if (intent === "verify") {
    const code = String(form.get("code") ?? "").replace(/\D/g, "");
    if (!(await rateLimit(`otp-verify:${email}`, 10, 900))) {
      return data<ActionResult>({ step: "code", email, error: "ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาที" }, { status: 429 });
    }
    const [otp] = await db
      .select()
      .from(schema.emailOtps)
      .where(and(eq(schema.emailOtps.email, email), isNull(schema.emailOtps.usedAt), gt(schema.emailOtps.expiresAt, Date.now())))
      .orderBy(desc(schema.emailOtps.id))
      .limit(1);
    if (!otp || otp.attempts >= 5 || otp.codeHash !== (await sha256(`${email}:${code}`))) {
      if (otp) await db.update(schema.emailOtps).set({ attempts: otp.attempts + 1 }).where(eq(schema.emailOtps.id, otp.id));
      return data<ActionResult>({ step: "code", email, error: "รหัสไม่ถูกต้องหรือหมดอายุ" }, { status: 400 });
    }
    await db.update(schema.emailOtps).set({ usedAt: Date.now() }).where(eq(schema.emailOtps.id, otp.id));
    return redirect("/orders", { headers: { "Set-Cookie": await createBuyerSession(email) } });
  }

  return data<ActionResult>({ step: "email", error: "คำขอไม่ถูกต้อง" }, { status: 400 });
}

export default function Orders({ loaderData, actionData }: Route.ComponentProps) {
  const { email, orders, siteKey } = loaderData;
  const nav = useNavigation();
  const busy = nav.state === "submitting";

  if (email) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold">คำสั่งซื้อของฉัน</h1>
            <p className="text-sm text-slate-500">{email}</p>
          </div>
          <Form method="post">
            <button name="intent" value="logout" className="btn-ghost text-sm">ออกจากระบบ</button>
          </Form>
        </div>
        {orders.length === 0 && <p className="py-12 text-center text-slate-500">ยังไม่มีคำสั่งซื้อ</p>}
        <ul className="space-y-2">
          {orders.map((o) => (
            <li key={o.code}>
              <Link to={`/order/${o.token}`} className="card flex items-center justify-between gap-3 p-4 hover:border-brand-500">
                <div>
                  <div className="font-semibold">{o.code}</div>
                  <div className="text-xs text-slate-500">{formatDate(o.createdAt, true)}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold">{formatBaht(o.total)}</div>
                  <StatusBadge status={o.status} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const step = actionData?.step ?? "email";
  return (
    <div className="mx-auto max-w-md">
      <h1 className="mb-1 text-xl font-bold">ตรวจสอบคำสั่งซื้อ</h1>
      <p className="mb-4 text-sm text-slate-500">กรอกอีเมลที่ใช้สั่งซื้อ ระบบจะส่งรหัสยืนยัน 6 หลักไปให้</p>
      {step === "email" ? (
        <Form method="post" className="card space-y-3 p-4">
          <input name="email" type="email" inputMode="email" autoComplete="email" required placeholder="you@example.com" defaultValue={actionData?.email} className="input" />
          <Turnstile siteKey={siteKey} />
          {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
          <button name="intent" value="send" className="btn-primary w-full" disabled={busy}>
            {busy ? "กำลังส่ง…" : "ส่งรหัสยืนยัน"}
          </button>
        </Form>
      ) : (
        <Form method="post" className="card space-y-3 p-4">
          <input type="hidden" name="email" value={actionData?.email} />
          <Alert kind="info">หากอีเมล <b>{actionData?.email}</b> มีคำสั่งซื้อ คุณจะได้รับรหัสภายใน 1–2 นาที (ตรวจสอบกล่องจดหมายขยะด้วย)</Alert>
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            placeholder="______"
            className="input text-center text-2xl tracking-[.5em]"
          />
          {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
          <button name="intent" value="verify" className="btn-primary w-full" disabled={busy}>ยืนยัน</button>
          <Link to="/orders" reloadDocument className="block text-center text-sm text-slate-500">เปลี่ยนอีเมล</Link>
        </Form>
      )}
    </div>
  );
}
