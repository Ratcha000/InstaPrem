import { useEffect, useState } from "react";
import { Form, Link, data, useNavigation, useRevalidator, useSearchParams } from "react-router";
import { renderSVG } from "uqr";
import type { Route } from "./+types/order";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { maskEmail, requireOrderOwner } from "~/lib/order-access.server";
import { cart } from "~/lib/cart";
import { formatBaht } from "~/lib/money";
import { cancelPendingOrder, getDelivery, submitSlip } from "~/lib/orders.server";
import { promptPayPayload } from "~/lib/promptpay";
import { rateLimit } from "~/lib/rate-limit.server";
import { copyTemplate, getSettings } from "~/lib/settings.server";
import { Alert, CopyButton, Countdown, StatusBadge, TicketStatusBadge, formatDate } from "~/components/ui";
import { TICKET_RESOLUTION, isClosed } from "~/lib/tickets";
import { latestTicketsForOrder } from "~/lib/tickets.server";
import { Steps } from "./checkout";
import { Icon } from "~/components/icons";
import { Ornament, XMAS } from "~/components/xmas";
import { CredentialList } from "~/components/credential";
import { credentialText, type CopyContext, type CopyTemplate } from "~/lib/credential-text";
import { shopUI } from "~/lib/shop-ui";

export async function loader({ request, params }: Route.LoaderArgs) {
  // ต้องเป็นเจ้าของที่ login อยู่เท่านั้น (ลิงก์หลุดไปถึงคนอื่นก็ดูรหัสไม่ได้)
  const found = await requireOrderOwner(request, params.token);
  if (found.legacy) {
    return { locked: true as const, code: found.order.code, maskedEmail: maskEmail(found.order.email), googleLinked: found.customer.googleLinked };
  }
  const { order, items, customer } = found;
  const s = await getSettings();
  const base = {
    locked: false as const,
    contactLine: s.contactLine,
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
    isOwner: true,
  };

  if (order.status === "paid") {
    const [delivery, tickets] = await Promise.all([
      getDelivery(order.id),
      latestTicketsForOrder(customer.id, order.id),
    ]);
    return {
      ...base,
      token: order.token,
      delivery: delivery.map((d) => ({ ...d, ticket: tickets?.get(d.id) ?? null })),
      copy: {
        template: copyTemplate(s),
        ctx: { customerName: customer.name, orderCode: order.code, shopName: s.shopName, contactLine: s.contactLine },
      },
      payment: null,
      lastError: null,
    };
  }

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
  const code = loaderData?.locked ? loaderData.code : (loaderData?.order.code ?? "");
  return [{ title: `คำสั่งซื้อ ${code}` }, { name: "robots", content: "noindex" }];
}

export async function action({ request, params }: Route.ActionArgs) {
  const found = await requireOrderOwner(request, params.token);
  if (found.legacy) throw data("ไม่มีสิทธิ์ทำรายการกับคำสั่งซื้อนี้", { status: 403 });
  const { order } = found;
  const form = await request.formData();
  if (form.get("intent") === "cancel") {
    // ยกเลิกได้เฉพาะออเดอร์ที่ยังไม่ได้ส่งสลิป
    if (!(await cancelPendingOrder(order.id))) {
      return { status: "failed" as const, message: "ยกเลิกไม่ได้ เพราะคำสั่งซื้อนี้ไม่อยู่ในสถานะรอชำระเงินแล้ว" };
    }
    return { status: "cancelled" as const };
  }
  // หมดเวลาแล้ว = ยกเลิกและคืนสต็อกไปแล้ว → ไม่รับสลิป (ต้องสั่งใหม่ หรือติดต่อร้านถ้าโอนไปแล้ว)
  if (order.status === "expired") {
    return { status: "failed" as const, message: "หมดเวลาชำระเงินแล้ว คำสั่งซื้อนี้ถูกยกเลิกและคืนสินค้าเข้าสต็อกแล้ว" };
  }
  if (!["pending", "reviewing"].includes(order.status)) {
    return { status: "failed" as const, message: "คำสั่งซื้อนี้ไม่สามารถชำระเงินได้แล้ว" };
  }
  if (!(await rateLimit(`slip:${order.id}`, 8, 3600))) {
    return { status: "failed" as const, message: "อัปโหลดสลิปบ่อยเกินไป กรุณารอสักครู่หรือติดต่อร้าน" };
  }
  const file = form.get("slip");
  if (!(file instanceof File) || !file.size) return { status: "failed" as const, message: "กรุณาเลือกรูปสลิป" };
  return submitSlip(order, file);
}

function OrderPage({ loaderData, actionData }: Route.ComponentProps) {
  if (loaderData.locked) return <LegacyOrder code={loaderData.code} maskedEmail={loaderData.maskedEmail} googleLinked={loaderData.googleLinked} />;
  return <OrderView loaderData={loaderData} actionData={actionData} />;
}

/** ออเดอร์ก่อนมีระบบสมาชิก ที่ยังไม่ได้ผูกกับบัญชีนี้ */
function LegacyOrder({ code, maskedEmail, googleLinked }: { code: string; maskedEmail: string; googleLinked: boolean }) {
  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <Icon name="lock" className="mx-auto h-10 w-10 text-slate-400" />
      <h1 className="mt-3 text-lg font-bold">คำสั่งซื้อ {code}</h1>
      <p className="mt-2 text-sm text-slate-600">
        คำสั่งซื้อนี้สั่งด้วยอีเมล <b className="break-all">{maskedEmail}</b> ก่อนมีระบบสมาชิก
        <br />
        {googleLinked
          ? "บัญชีที่คุณใช้อยู่เป็นคนละอีเมลกับคำสั่งซื้อนี้"
          : "เพื่อความปลอดภัย กรุณาเข้าสู่ระบบด้วย Google โดยใช้อีเมลเดียวกับที่สั่งซื้อ แล้วเปิดลิงก์นี้อีกครั้ง"}
      </p>
      <p className="mt-2 text-xs text-slate-500">หากเข้าไม่ได้ กรุณาติดต่อร้านพร้อมเลขคำสั่งซื้อ</p>
      <Link to="/account" className="btn-outline mt-6">บัญชีของฉัน</Link>
    </div>
  );
}

type OrderData = Exclude<Route.ComponentProps["loaderData"], { locked: true }>;

function OrderView({ loaderData, actionData }: { loaderData: OrderData; actionData: Route.ComponentProps["actionData"] }) {
  const { order, items, delivery, payment, lastError, isOwner, contactLine } = loaderData;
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

      {order.status === "paid" && delivery && <Delivery delivery={delivery} reportable={isOwner} token={loaderData.token ?? ""} copy={"copy" in loaderData ? loaderData.copy : undefined} />}
      {order.status === "pending" && payment && (
        <Payment order={order} payment={payment} error={actionData?.status === "failed" ? actionData.message : lastError} />
      )}
      {order.status === "pending" && isOwner && <CancelOrder />}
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
      {order.status === "expired" && (
        <div className="space-y-4">
          <Alert kind="warn">
            <b>หมดเวลาชำระเงินแล้ว</b>
            <br />
            คำสั่งซื้อนี้ถูกยกเลิก และสินค้าถูกคืนเข้าสต็อกแล้ว กรุณาสั่งซื้อใหม่
            <br />
            <span className="text-xs">
              หากคุณโอนเงินไปแล้ว กรุณาติดต่อร้านพร้อมเลขคำสั่งซื้อ {order.code} และสลิป{contactLine ? ` (${contactLine})` : ""}
            </span>
          </Alert>
          <Link to="/products" className="btn-primary w-full">สั่งซื้อใหม่</Link>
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

type LoaderData = OrderData;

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

function CancelOrder() {
  const busy = useNavigation().state === "submitting";
  return (
    <Form
      method="post"
      className="mt-3 text-center"
      onSubmit={(e) => {
        if (!confirm("ยกเลิกคำสั่งซื้อนี้? (ถ้าโอนเงินแล้ว ให้อัปโหลดสลิปแทน ห้ามยกเลิก)")) e.preventDefault();
      }}
    >
      <button name="intent" value="cancel" className="text-sm text-slate-500 underline hover:text-rose-600" disabled={busy}>
        ยกเลิกคำสั่งซื้อนี้
      </button>
    </Form>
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

type DeliveryItem = NonNullable<LoaderData["delivery"]>[number];

function Delivery({
  delivery,
  reportable,
  token,
  copy,
}: {
  delivery: NonNullable<LoaderData["delivery"]>;
  reportable: boolean;
  token: string;
  copy?: { template: CopyTemplate; ctx: CopyContext };
}) {
  const all = credentialText(delivery, copy?.template, copy?.ctx);

  // จัดกลุ่มตามหมวด (ลำดับเลข # นับต่อเนื่องทั้งออเดอร์ ให้ตรงกับไฟล์ที่คัดลอก)
  const groups: { category: string; items: { d: DeliveryItem; no: number }[] }[] = [];
  delivery.forEach((d, i) => {
    let g = groups.find((x) => x.category === d.categoryName);
    if (!g) groups.push((g = { category: d.categoryName, items: [] }));
    g.items.push({ d, no: i + 1 });
  });
  const problems = delivery.filter((d) => d.ticket && !isClosed(d.ticket.status)).length;

  return (
    <div className="space-y-4">
      <div className="relative">
        <Alert kind="success">
          <div className={XMAS ? "pr-12" : ""}>
            <b>ชำระเงินสำเร็จ</b> นี่คือข้อมูลสำหรับเข้าใช้งาน กรุณาอย่าเปลี่ยนรหัสผ่านหรือข้อมูลบัญชี
          </div>
        </Alert>
        <Ornament name="ginger" className="absolute -top-3 right-3 h-auto w-10 rotate-12" />
      </div>

      {delivery.length > 0 && (
        <div className="card space-y-3 p-4">
          <div className="text-sm">
            ได้รับทั้งหมด <b>{delivery.length} ชิ้น</b>
            {groups.length > 1 && <> ใน <b>{groups.length} หมวด</b> ({groups.map((g) => `${g.category} ${g.items.length}`).join(" · ")})</>}
            {problems > 0 && <span className="ml-1 font-semibold text-amber-700">· กำลังแจ้งปัญหา {problems} ชิ้น</span>}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <a href={`/order/${token}/export`} download className="btn-primary min-h-11 text-sm">
              <Icon name="download" className="h-4 w-4" /> ดาวน์โหลด Excel
            </a>
            <CopyButton value={all} label="คัดลอกทั้งหมด" className="min-h-11 text-sm" />
          </div>
        </div>
      )}

      {groups.map((g) => (
        <section key={g.category} className="space-y-3">
          {groups.length > 1 && (
            <h2 className="flex items-center gap-2 pt-2 font-semibold text-slate-700">
              {g.category} <span className="badge bg-slate-100 text-slate-600">{g.items.length} ชิ้น</span>
            </h2>
          )}
          {g.items.map(({ d, no }) => (
            <DeliveryCard key={d.id} d={d} no={no} reportable={reportable} />
          ))}
        </section>
      ))}
      {delivery.length === 0 && <Alert kind="warn">กำลังเตรียมสินค้า กรุณาติดต่อร้านพร้อมเลขคำสั่งซื้อ</Alert>}
    </div>
  );
}

function DeliveryCard({ d, no, reportable }: { d: DeliveryItem; no: number; reportable: boolean }) {
  const t = d.ticket;
  const open = t && !isClosed(t.status);
  return (
    <div className={`card overflow-hidden ${open ? "border-amber-300 ring-1 ring-amber-200" : ""}`}>
      <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2 ${open ? "bg-amber-50" : "bg-brand-50"}`}>
        <span className="font-semibold text-brand-900">#{no} {d.productName}</span>
        <span className="flex items-center gap-2">
          {t && <TicketStatusBadge status={t.status} />}
          {d.expiresAt && <span className="text-xs text-slate-600">หมดอายุ {formatDate(d.expiresAt)}</span>}
        </span>
      </div>
      <CredentialList credential={d.credential} screenInfo={d.screenInfo} expiresAt={d.expiresAt} />
      {reportable &&
        (open ? (
          <Link to={`/account/tickets/${t.code}`} className="flex items-center justify-center gap-2 border-t border-amber-200 bg-amber-50 py-2.5 text-sm font-medium text-amber-800 hover:bg-amber-100">
            <Icon name="alert" className="h-4 w-4" /> กำลังแจ้งปัญหา ({t.code}) — ดูความคืบหน้า
            {t.customerUnread && <span className="h-2 w-2 rounded-full bg-rose-500" aria-label="มีอัปเดตใหม่" />}
          </Link>
        ) : (
          <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5 text-sm">
            {t ? (
              <Link to={`/account/tickets/${t.code}`} className="text-slate-500 hover:text-brand-700">
                แจ้งปัญหาแล้ว: {t.resolution ? TICKET_RESOLUTION[t.resolution] : "ปิดเรื่อง"}
              </Link>
            ) : (
              <span />
            )}
            <Link to={`/account/tickets/new?item=${d.id}`} className="flex items-center gap-1 text-rose-600 hover:underline">
              <Icon name="alert" className="h-4 w-4" /> {t ? "แจ้งปัญหาอีกครั้ง" : "ใช้งานไม่ได้? แจ้งปัญหา"}
            </Link>
          </div>
        ))}
    </div>
  );
}

export function headers() {
  return { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/order.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("order", OrderPage);
export type PageProps = Route.ComponentProps;
