import { useEffect, useState } from "react";
import { Form, Link, data, useNavigation, useRevalidator, useSearchParams } from "react-router";
import { renderSVG } from "uqr";
import type { Route } from "./+types/order";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { getCustomer } from "~/lib/auth.server";
import { cart } from "~/lib/cart";
import { formatBaht } from "~/lib/money";
import { getDelivery, getOrderByToken, submitSlip } from "~/lib/orders.server";
import { promptPayPayload } from "~/lib/promptpay";
import { rateLimit } from "~/lib/rate-limit.server";
import { getSettings } from "~/lib/settings.server";
import { Alert, CopyButton, Countdown, StatusBadge, formatDate } from "~/components/ui";
import { Steps } from "./checkout";
import { Icon } from "~/components/icons";

export async function loader({ request, params }: Route.LoaderArgs) {
  const found = await getOrderByToken(params.token);
  if (!found) throw data("ไม่พบคำสั่งซื้อ", { status: 404 });
  const { order, items } = found;
  const customer = await getCustomer(request);
  const base = {
    order: {
      code: order.code,
      email: order.email,
      status: order.status,
      total: order.total,
      expiresAt: order.expiresAt,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
    },
    items: items.map((i) => ({ name: i.productName, qty: i.qty, unitPrice: i.unitPrice })),
    /** เจ้าของออเดอร์ที่ login อยู่ → แจ้งปัญหาสินค้าแต่ละชิ้นได้ */
    isOwner: !!customer && order.customerId === customer.id,
  };

  if (order.status === "paid") {
    return { ...base, delivery: await getDelivery(order.id), payment: null, lastError: null };
  }

  const s = await getSettings();
  const [last] = await getDb()
    .select({ result: schema.payments.result, reason: schema.payments.reason })
    .from(schema.payments)
    .where(eq(schema.payments.orderId, order.id))
    .orderBy(desc(schema.payments.id))
    .limit(1);
  return {
    ...base,
    delivery: null,
    lastError: last?.result === "failed" ? last.reason : null,
    payment: {
      qrSvg: s.promptpayId ? renderSVG(promptPayPayload(s.promptpayId, order.total), { border: 1 }) : null,
      promptpayId: s.promptpayId,
      bankName: s.bankName,
      bankAccountNumber: s.bankAccountNumber,
      bankAccountName: s.bankAccountName,
    },
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `คำสั่งซื้อ ${loaderData?.order.code ?? ""}` }, { name: "robots", content: "noindex" }];
}

export async function action({ request, params }: Route.ActionArgs) {
  const found = await getOrderByToken(params.token);
  if (!found) throw data("ไม่พบคำสั่งซื้อ", { status: 404 });
  const { order } = found;
  if (!["pending", "expired", "reviewing"].includes(order.status)) {
    return { status: "failed" as const, message: "คำสั่งซื้อนี้ไม่สามารถชำระเงินได้แล้ว" };
  }
  if (!(await rateLimit(`slip:${order.id}`, 8, 3600))) {
    return { status: "failed" as const, message: "อัปโหลดสลิปบ่อยเกินไป กรุณารอสักครู่หรือติดต่อร้าน" };
  }
  const form = await request.formData();
  const file = form.get("slip");
  if (!(file instanceof File) || !file.size) return { status: "failed" as const, message: "กรุณาเลือกรูปสลิป" };
  return submitSlip(order, file, new URL(request.url).origin);
}

export default function OrderPage({ loaderData, actionData }: Route.ComponentProps) {
  const { order, items, delivery, payment, lastError, isOwner } = loaderData;
  const [sp, setSp] = useSearchParams();
  const revalidator = useRevalidator();

  // มาจากตะกร้า → ล้างตะกร้าหลังสร้างออเดอร์สำเร็จ
  useEffect(() => {
    if (sp.get("clear") === "1") {
      cart.clear();
      setSp({}, { replace: true, preventScrollReset: true });
    }
  }, [sp, setSp]);

  // รอตรวจสอบ → รีเฟรชสถานะทุก 10 วินาที
  useEffect(() => {
    if (order.status !== "reviewing") return;
    const t = setInterval(() => revalidator.revalidate(), 10_000);
    return () => clearInterval(t);
  }, [order.status, revalidator]);

  return (
    <div className="mx-auto max-w-2xl">
      <Steps step={order.status === "paid" ? 3 : 2} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">คำสั่งซื้อ {order.code}</h1>
        <StatusBadge status={order.status} />
      </div>

      {order.status === "paid" && delivery && <Delivery delivery={delivery} reportable={isOwner} />}
      {order.status === "pending" && payment && (
        <Payment order={order} payment={payment} error={actionData?.status === "failed" ? actionData.message : lastError} />
      )}
      {order.status === "reviewing" && (
        <div className="space-y-4">
          <Alert kind="info">
            <b>ได้รับสลิปแล้ว กำลังตรวจสอบ</b>
            <br />
            {actionData?.status === "reviewing" ? actionData.message : "เจ้าหน้าที่กำลังตรวจสอบการชำระเงิน หน้านี้จะอัปเดตอัตโนมัติ"}
          </Alert>
          {payment && <SlipForm error={actionData?.status === "failed" ? actionData.message : null} again />}
        </div>
      )}
      {order.status === "expired" && payment && (
        <div className="space-y-4">
          <Alert kind="warn">
            คำสั่งซื้อหมดเวลาชำระเงินแล้ว หากคุณ<b>โอนเงินไปแล้ว</b> สามารถอัปโหลดสลิปด้านล่างได้ ระบบจะพยายามจองสินค้าให้อีกครั้ง
          </Alert>
          <SlipForm error={actionData?.status === "failed" ? actionData.message : null} />
          <Link to="/products" className="btn-outline w-full">สั่งซื้อใหม่</Link>
        </div>
      )}
      {order.status === "cancelled" && <Alert kind="error">คำสั่งซื้อนี้ถูกยกเลิกแล้ว หากมีข้อสงสัยกรุณาติดต่อร้าน</Alert>}

      <div className="card mt-4 p-4 text-sm">
        <h2 className="mb-2 font-semibold">รายละเอียด</h2>
        {items.map((i, idx) => (
          <div key={idx} className="flex justify-between py-1">
            <span>{i.name} × {i.qty}</span>
            <span>{formatBaht(i.unitPrice * i.qty)}</span>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-slate-100 pt-2 font-bold">
          <span>รวม</span>
          <span>{formatBaht(order.total)}</span>
        </div>
        <div className="mt-3 space-y-1 text-slate-500">
          <div>อีเมล: {order.email}</div>
          <div>สั่งซื้อเมื่อ: {formatDate(order.createdAt, true)}</div>
          {order.paidAt && <div>ชำระเงินเมื่อ: {formatDate(order.paidAt, true)}</div>}
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">
        บันทึกลิงก์หน้านี้ไว้ หรือดูย้อนหลังได้ที่ <Link to="/account" className="text-brand-700 underline">บัญชีของฉัน</Link>
      </p>
    </div>
  );
}

type LoaderData = Route.ComponentProps["loaderData"];

function Payment({ order, payment, error }: { order: LoaderData["order"]; payment: NonNullable<LoaderData["payment"]>; error: string | null }) {
  const revalidator = useRevalidator();
  return (
    <div className="space-y-4">
      <div className="card p-4 text-center">
        <div className="text-sm text-slate-500">ยอดที่ต้องชำระ</div>
        <div className="text-3xl font-bold text-brand-700">{formatBaht(order.total)}</div>
        <div className="mt-1 text-sm text-slate-500">
          กรุณาชำระภายใน{" "}
          <b className="text-rose-600">
            <Countdown until={order.expiresAt} onDone={() => revalidator.revalidate()} />
          </b>{" "}
          นาที
        </div>
        {payment.qrSvg && (
          <div className="mx-auto mt-4 w-60 max-w-full rounded-2xl border border-slate-200 bg-white p-3">
            <div className="mb-2 rounded-lg bg-[#113566] py-1 text-sm font-bold text-white">PromptPay</div>
            <div className="[&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: payment.qrSvg }} />
            <div className="mt-2 text-xs text-slate-500">สแกนด้วยแอปธนาคาร ยอดเงินขึ้นอัตโนมัติ</div>
          </div>
        )}
        {payment.bankAccountNumber && (
          <div className="mt-4 rounded-xl bg-slate-50 p-3 text-left text-sm">
            <div className="text-slate-500">หรือโอนเข้าบัญชี</div>
            <div className="font-semibold">{payment.bankName}</div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-lg font-bold tracking-wide">{payment.bankAccountNumber}</span>
              <CopyButton value={payment.bankAccountNumber.replace(/\D/g, "")} />
            </div>
            <div className="text-slate-600">ชื่อบัญชี: {payment.bankAccountName}</div>
          </div>
        )}
        {!payment.qrSvg && !payment.bankAccountNumber && (
          <Alert kind="warn">ร้านยังไม่ได้ตั้งค่าช่องทางชำระเงิน</Alert>
        )}
      </div>
      <SlipForm error={error} />
    </div>
  );
}

function SlipForm({ error, again = false }: { error: string | null; again?: boolean }) {
  const nav = useNavigation();
  const busy = nav.state === "submitting";
  const [preview, setPreview] = useState<string | null>(null);
  return (
    <Form method="post" encType="multipart/form-data" className="card space-y-3 p-4">
      <h2 className="font-semibold">{again ? "อัปโหลดสลิปใหม่ (ถ้าต้องการ)" : "อัปโหลดสลิปการโอนเงิน"}</h2>
      <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 hover:border-brand-500">
        {preview ? <img src={preview} alt="สลิป" className="max-h-64 rounded-lg" /> : <><Icon name="receipt" className="h-10 w-10 text-slate-400" />แตะเพื่อเลือกรูปสลิป</>}
        <input
          type="file"
          name="slip"
          accept="image/jpeg,image/png,image/webp"
          required
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            setPreview(f ? URL.createObjectURL(f) : null);
          }}
        />
      </label>
      {error && <Alert kind="error">{error}</Alert>}
      <button className="btn-primary w-full" disabled={busy || !preview}>
        {busy ? "กำลังตรวจสอบสลิป…" : "ส่งสลิปและรับสินค้า"}
      </button>
      <p className="text-center text-xs text-slate-500">ระบบตรวจสลิปอัตโนมัติ ได้รับรหัสทันทีเมื่อผ่าน</p>
    </Form>
  );
}

function Delivery({ delivery, reportable }: { delivery: NonNullable<LoaderData["delivery"]>; reportable: boolean }) {
  const all = delivery
    .map((d, i) =>
      [
        `#${i + 1} ${d.productName}`,
        d.credential.email && `อีเมล: ${d.credential.email}`,
        d.credential.password && `รหัสผ่าน: ${d.credential.password}`,
        d.credential.profile && `จอ/โปรไฟล์: ${d.credential.profile}`,
        d.credential.pin && `PIN: ${d.credential.pin}`,
        d.expiresAt && `หมดอายุ: ${formatDate(d.expiresAt)}`,
        d.credential.note && `หมายเหตุ: ${d.credential.note}`,
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");

  return (
    <div className="space-y-4">
      <Alert kind="success"><b>ชำระเงินสำเร็จ</b> นี่คือข้อมูลสำหรับเข้าใช้งาน กรุณาอย่าเปลี่ยนรหัสผ่านหรือข้อมูลบัญชี</Alert>
      {delivery.map((d, i) => (
        <div key={d.id} className="card overflow-hidden">
          <div className="flex items-center justify-between bg-brand-50 px-4 py-2">
            <span className="font-semibold text-brand-900">#{i + 1} {d.productName}</span>
            {d.expiresAt && <span className="text-xs text-slate-600">หมดอายุ {formatDate(d.expiresAt)}</span>}
          </div>
          <dl className="divide-y divide-slate-100">
            <Field label="อีเมล / ชื่อผู้ใช้" value={d.credential.email} />
            <Field label="รหัสผ่าน" value={d.credential.password} />
            <Field label="จอ / โปรไฟล์" value={d.credential.profile ?? d.screenInfo ?? undefined} />
            <Field label="PIN" value={d.credential.pin} />
            <Field label="วันหมดอายุ" value={d.expiresAt ? formatDate(d.expiresAt) : undefined} copy={false} />
            {d.credential.note && (
              <div className="px-4 py-3 text-sm">
                <dt className="text-slate-500">หมายเหตุ</dt>
                <dd className="whitespace-pre-line">{d.credential.note}</dd>
              </div>
            )}
          </dl>
          {reportable && (
            <Link to={`/account/tickets/new?item=${d.id}`} className="flex items-center justify-center gap-2 border-t border-slate-100 py-2.5 text-sm text-rose-600 hover:bg-rose-50">
              <Icon name="alert" className="h-4 w-4" /> ใช้งานไม่ได้? แจ้งปัญหา
            </Link>
          )}
        </div>
      ))}
      {delivery.length > 0 && <CopyButton value={all} label="คัดลอกทั้งหมด" className="w-full min-h-11 text-sm" />}
      {delivery.length === 0 && <Alert kind="warn">กำลังเตรียมสินค้า กรุณาติดต่อร้านพร้อมเลขคำสั่งซื้อ</Alert>}
    </div>
  );
}

function Field({ label, value, copy = true }: { label: string; value?: string; copy?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-slate-500">{label}</dt>
        <dd className="break-all font-mono text-base font-semibold">{value}</dd>
      </div>
      {copy && <CopyButton value={value} />}
    </div>
  );
}

export function headers() {
  return { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
}
