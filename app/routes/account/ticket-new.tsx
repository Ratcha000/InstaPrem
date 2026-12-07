import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/ticket-new";
import { requireCustomer } from "~/lib/auth.server";
import { rateLimit } from "~/lib/rate-limit.server";
import { MAX_TICKET_BODY, MAX_TICKET_IMAGES, TICKET_TOPICS, isTicketTopic } from "~/lib/tickets";
import { cleanBody, createTicket, imagesFromForm, openTicketForItem, ownedStockItem } from "~/lib/tickets.server";
import { Alert, formatDate } from "~/components/ui";
import { MultiImageInput } from "~/components/image-input";

async function loadItem(request: Request) {
  const customer = await requireCustomer(request);
  const itemId = Number(new URL(request.url).searchParams.get("item"));
  const item = await ownedStockItem(customer.id, itemId);
  if (!item) throw data("ไม่พบสินค้านี้ในบัญชีของคุณ", { status: 404 });
  const open = await openTicketForItem(item.id);
  if (open) throw redirect(`/account/tickets/${open}`); // มีเรื่องค้างอยู่แล้ว → ไปคุยต่อในเรื่องเดิม
  return { customer, item };
}

export async function loader({ request }: Route.LoaderArgs) {
  const { item } = await loadItem(request);
  return { item: { productName: item.productName, orderCode: item.orderCode, expiresAt: item.expiresAt } };
}

export function meta() {
  return [{ title: "แจ้งปัญหาสินค้า" }];
}

export async function action({ request }: Route.ActionArgs) {
  const { customer, item } = await loadItem(request);
  const form = await request.formData();
  const topic = form.get("topic");
  const body = cleanBody(form.get("body"));
  if (!isTicketTopic(topic)) return data({ error: "กรุณาเลือกหัวข้อปัญหา" }, { status: 400 });
  if (body.length < 5) return data({ error: "กรุณาอธิบายปัญหาอย่างน้อย 5 ตัวอักษร" }, { status: 400 });
  const imgs = imagesFromForm(form);
  if ("error" in imgs) return data({ error: imgs.error }, { status: 400 });
  if (!(await rateLimit(`ticket:${customer.id}`, 10, 3600))) {
    return data({ error: "แจ้งปัญหาบ่อยเกินไป กรุณารอสักครู่" }, { status: 429 });
  }
  const ticket = await createTicket({ customerId: customer.id, customerEmail: customer.email, item, topic, body, files: imgs.files });
  return redirect(`/account/tickets/${ticket.code}`);
}

export default function TicketNew({ loaderData, actionData }: Route.ComponentProps) {
  const { item } = loaderData;
  const busy = useNavigation().state === "submitting";
  return (
    <div className="space-y-4">
      <Link to="/account" className="text-sm text-slate-500">← สินค้าของฉัน</Link>
      <div className="card p-4">
        <div className="text-xs text-slate-500">แจ้งปัญหาสำหรับ</div>
        <div className="font-semibold">{item.productName}</div>
        <div className="text-xs text-slate-500">
          ออเดอร์ {item.orderCode}{item.expiresAt ? ` · หมดอายุ ${formatDate(item.expiresAt)}` : ""}
        </div>
      </div>
      <Form method="post" encType="multipart/form-data" className="card space-y-4 p-4">
        <fieldset>
          <legend className="label">ปัญหาที่พบ</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(TICKET_TOPICS).map(([k, label]) => (
              <label key={k} className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
                <input type="radio" name="topic" value={k} required className="h-4 w-4 accent-brand-600" />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="label" htmlFor="body">รายละเอียด</label>
          <textarea
            id="body"
            name="body"
            rows={5}
            required
            minLength={5}
            maxLength={MAX_TICKET_BODY}
            placeholder="เช่น ข้อความ error ที่ขึ้น, เกิดขึ้นตั้งแต่เมื่อไร, ใช้กับอุปกรณ์อะไร"
            className="input"
          />
        </div>
        <div>
          <div className="label">รูปประกอบ (ไม่บังคับ สูงสุด {MAX_TICKET_IMAGES} รูป)</div>
          <MultiImageInput name="images" max={MAX_TICKET_IMAGES} />
          <p className="mt-1 text-xs text-slate-500">แนะนำให้แนบภาพหน้าจอที่ขึ้น error</p>
        </div>
        {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "กำลังส่ง…" : "ส่งเรื่องแจ้งปัญหา"}</button>
      </Form>
    </div>
  );
}
