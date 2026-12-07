import { useEffect } from "react";
import { Form, Link, data, useNavigation, useRevalidator } from "react-router";
import type { Route } from "./+types/ticket";
import { requireCustomer } from "~/lib/auth.server";
import { rateLimit } from "~/lib/rate-limit.server";
import { MAX_TICKET_BODY, MAX_TICKET_IMAGES, TICKET_RESOLUTION, TICKET_TOPICS, isClosed, ticketStep } from "~/lib/tickets";
import {
  cleanBody,
  customerReply,
  getCustomerTicket,
  imagesFromForm,
  markCustomerRead,
  replacementCredential,
  ticketMessages,
} from "~/lib/tickets.server";
import { Alert, CopyButton, TicketStatusBadge, formatDate } from "~/components/ui";
import { MultiImageInput } from "~/components/image-input";
import { Icon } from "~/components/icons";
import { TicketThread } from "~/components/ticket-thread";

export async function loader({ request, params }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  const ticket = await getCustomerTicket(customer.id, params.code);
  if (!ticket) throw data("ไม่พบเรื่องนี้", { status: 404 });
  if (ticket.customerUnread) await markCustomerRead(ticket.id);
  const [messages, replacement] = await Promise.all([ticketMessages(ticket.id), replacementCredential(ticket)]);
  return {
    ticket: {
      code: ticket.code,
      productName: ticket.productName,
      topic: ticket.topic,
      status: ticket.status,
      resolution: ticket.resolution,
      createdAt: ticket.createdAt,
      closedAt: ticket.closedAt,
    },
    messages,
    replacement,
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `แจ้งปัญหา ${loaderData?.ticket.code ?? ""}` }];
}

export function headers() {
  return { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
}

export async function action({ request, params }: Route.ActionArgs) {
  const customer = await requireCustomer(request);
  const ticket = await getCustomerTicket(customer.id, params.code);
  if (!ticket) throw data("ไม่พบเรื่องนี้", { status: 404 });
  const form = await request.formData();
  const body = cleanBody(form.get("body"));
  if (!body) return data({ error: "กรุณาพิมพ์ข้อความ" }, { status: 400 });
  const imgs = imagesFromForm(form);
  if ("error" in imgs) return data({ error: imgs.error }, { status: 400 });
  if (!(await rateLimit(`ticket-msg:${customer.id}`, 30, 3600))) {
    return data({ error: "ส่งข้อความบ่อยเกินไป กรุณารอสักครู่" }, { status: 429 });
  }
  const res = await customerReply(ticket, customer.email, body, imgs.files);
  return "error" in res ? data({ error: res.error }, { status: 409 }) : { ok: true };
}

const STEPS = ["แจ้งเรื่อง", "กำลังดำเนินการ", "เสร็จสิ้น"];

export default function TicketPage({ loaderData, actionData }: Route.ComponentProps) {
  const { ticket, messages, replacement } = loaderData;
  const busy = useNavigation().state === "submitting";
  const closed = isClosed(ticket.status);
  const step = ticketStep(ticket.status);
  const revalidator = useRevalidator();

  // เรื่องที่ยังไม่ปิด → เช็คข้อความใหม่ทุก 30 วินาที
  useEffect(() => {
    if (closed) return;
    const t = setInterval(() => revalidator.revalidate(), 30_000);
    return () => clearInterval(t);
  }, [closed, revalidator]);

  return (
    <div className="space-y-4">
      <Link to="/account/tickets" className="text-sm text-slate-500">← เรื่องที่แจ้งทั้งหมด</Link>
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold">{ticket.productName}</h1>
          <TicketStatusBadge status={ticket.status} />
        </div>
        <div className="text-sm text-slate-500">{ticket.code} · {TICKET_TOPICS[ticket.topic]} · แจ้งเมื่อ {formatDate(ticket.createdAt, true)}</div>

        <ol className="mt-4 flex items-center gap-2 text-xs">
          {STEPS.map((label, i) => (
            <li key={label} className="flex flex-1 items-center gap-2">
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-bold ${i <= step ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-500"}`}>
                {i < step || (i === 2 && step === 2) ? <Icon name="check" className="h-4 w-4" /> : i + 1}
              </span>
              <span className={i === step ? "font-semibold" : "text-slate-500"}>{label}</span>
              {i < STEPS.length - 1 && <span className={`h-px flex-1 ${i < step ? "bg-brand-500" : "bg-slate-200"}`} />}
            </li>
          ))}
        </ol>
        {ticket.resolution && (
          <Alert kind={ticket.resolution === "rejected" ? "warn" : "success"}>
            <b>ผลการดำเนินการ:</b> {TICKET_RESOLUTION[ticket.resolution]} ({formatDate(ticket.closedAt, true)})
          </Alert>
        )}
      </div>

      {replacement && (
        <div className="card overflow-hidden">
          <div className="bg-emerald-50 px-4 py-2 font-semibold text-emerald-900">บัญชีใหม่ที่เปลี่ยนให้</div>
          <dl className="divide-y divide-slate-100">
            {[
              ["อีเมล / ชื่อผู้ใช้", replacement.credential.email],
              ["รหัสผ่าน", replacement.credential.password],
              ["จอ / โปรไฟล์", replacement.credential.profile],
              ["PIN", replacement.credential.pin],
            ].map(([label, value]) =>
              value ? (
                <div key={label} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <dt className="text-xs text-slate-500">{label}</dt>
                    <dd className="break-all font-mono font-semibold">{value}</dd>
                  </div>
                  <CopyButton value={value} />
                </div>
              ) : null,
            )}
            {replacement.expiresAt && <div className="px-4 py-3 text-sm text-slate-600">หมดอายุ {formatDate(replacement.expiresAt)}</div>}
            {replacement.credential.note && <div className="whitespace-pre-line px-4 py-3 text-sm">{replacement.credential.note}</div>}
          </dl>
        </div>
      )}

      <TicketThread messages={messages} viewer="customer" />

      {closed ? (
        <Alert kind="info">
          เรื่องนี้ปิดแล้ว หากยังพบปัญหา กรุณาแจ้งเรื่องใหม่ที่ <Link to="/account" className="font-semibold underline">สินค้าของฉัน</Link>
        </Alert>
      ) : (
        <Form key={messages.length} method="post" encType="multipart/form-data" className="card space-y-3 p-4">
          <textarea name="body" rows={3} required maxLength={MAX_TICKET_BODY} placeholder="พิมพ์ข้อความถึงเจ้าหน้าที่…" className="input" />
          <MultiImageInput name="images" max={MAX_TICKET_IMAGES} />
          {actionData && "error" in actionData && <Alert kind="error">{actionData.error}</Alert>}
          <button className="btn-primary w-full" disabled={busy}>{busy ? "กำลังส่ง…" : "ส่งข้อความ"}</button>
        </Form>
      )}
    </div>
  );
}
