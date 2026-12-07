import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/ticket-new";
import { requireCustomer } from "~/lib/auth.server";
import { rateLimit } from "~/lib/rate-limit.server";
import { MAX_TICKET_BODY, MAX_TICKET_IMAGES, TICKET_RESOLUTION, TICKET_TOPICS, isTicketTopic } from "~/lib/tickets";
import { cleanBody, createTickets, imagesFromForm, openTicketForItem, ownedStockItems } from "~/lib/tickets.server";
import { Alert, formatDate } from "~/components/ui";
import { MultiImageInput } from "~/components/image-input";

/** สินค้าที่เลือก (?item=1&item=2…) — ต้องเป็นของลูกค้าคนนี้ และยังไม่มีเรื่องเปิดค้าง */
async function loadItems(request: Request) {
  const customer = await requireCustomer(request);
  const ids = new URL(request.url).searchParams.getAll("item").map(Number);
  const owned = await ownedStockItems(customer.id, ids);
  if (!owned.length) throw data("ไม่พบสินค้านี้ในบัญชีของคุณ", { status: 404 });
  const items = owned.filter((i) => !i.openTicket);
  const pending = owned.filter((i) => i.openTicket);
  // เลือกมาชิ้นเดียวและมีเรื่องค้างอยู่แล้ว → ไปคุยต่อในเรื่องเดิม
  if (!items.length && pending.length === 1) throw redirect(`/account/tickets/${pending[0].openTicket}`);
  return { customer, items, pending };
}

export async function loader({ request }: Route.LoaderArgs) {
  const { items, pending } = await loadItems(request);
  const view = (i: (typeof items)[number]) => ({
    id: i.id,
    productName: i.productName,
    orderCode: i.orderCode,
    expiresAt: i.expiresAt,
    openTicket: i.openTicket,
    prevCount: i.prevCount,
    lastResolution: i.lastResolution,
  });
  return { items: items.map(view), pending: pending.map(view) };
}

export function meta() {
  return [{ title: "แจ้งปัญหาสินค้า" }];
}

export async function action({ request }: Route.ActionArgs) {
  const { customer, items } = await loadItems(request);
  if (!items.length) return data({ error: "สินค้าที่เลือกกำลังแจ้งปัญหาอยู่แล้วทั้งหมด" }, { status: 400 });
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
  const tickets = await createTickets({ customerId: customer.id, customerEmail: customer.email, items, topic, body, files: imgs.files });
  if (!tickets.length) {
    // ทุกชิ้นถูกแจ้งไปแล้วระหว่างนี้ (กดส่งซ้ำ / ส่งจากอีกแท็บ) → พาไปดูเรื่องที่มีอยู่แทนการสร้างซ้ำ
    const existing = items.length === 1 ? await openTicketForItem(items[0].id) : null;
    return redirect(existing ? `/account/tickets/${existing}` : "/account/tickets");
  }
  if (tickets.length === 1) return redirect(`/account/tickets/${tickets[0].code}`);
  return redirect(`/account/tickets?created=${tickets.length}`);
}

export default function TicketNew({ loaderData, actionData }: Route.ComponentProps) {
  const { items, pending } = loaderData;
  const busy = useNavigation().state === "submitting";
  const many = items.length > 1;
  return (
    <div className="space-y-4">
      <Link to="/account" className="text-sm text-slate-500">
        ← สินค้าของฉัน
      </Link>
      <div className="card p-4">
        <div className="mb-2 text-xs text-slate-500">
          {many ? `แจ้งปัญหาสำหรับ ${items.length} ชิ้น (แยกเป็นเรื่องละชิ้น ติดตามสถานะได้ทีละชิ้น)` : "แจ้งปัญหาสำหรับ"}
        </div>
        <ul className={many ? "divide-y divide-slate-100" : ""}>
          {items.map((i) => (
            <li key={i.id} className={many ? "py-2 first:pt-0 last:pb-0" : ""}>
              <div className="font-semibold">{i.productName}</div>
              <div className="text-xs text-slate-500">
                ออเดอร์ {i.orderCode}
                {i.expiresAt ? ` · หมดอายุ ${formatDate(i.expiresAt)}` : ""}
              </div>
              {i.prevCount > 0 && (
                <div className="mt-1 inline-block rounded-md bg-rose-50 px-2 py-0.5 text-xs text-rose-700">
                  เคยแจ้งแล้ว {i.prevCount} ครั้ง{i.lastResolution ? ` (ล่าสุด: ${TICKET_RESOLUTION[i.lastResolution]})` : ""} —
                  ครั้งนี้จะเปิดเป็นเรื่องใหม่ เจ้าหน้าที่จะเห็นประวัติเดิมด้วย
                </div>
              )}
            </li>
          ))}
        </ul>
        {!items.length && <p className="text-sm text-slate-500">ไม่มีสินค้าที่แจ้งได้</p>}
      </div>
      {pending.length > 0 && (
        <Alert kind="warn">
          ข้ามสินค้าที่กำลังแจ้งปัญหาอยู่แล้ว {pending.length} ชิ้น:{" "}
          {pending.map((p, n) => (
            <span key={p.id}>
              {n > 0 && ", "}
              <Link to={`/account/tickets/${p.openTicket}`} className="font-medium underline">
                {p.productName}
              </Link>
            </span>
          ))}
        </Alert>
      )}
      {items.length > 0 && (
        <Form method="post" encType="multipart/form-data" className="card space-y-4 p-4">
          <fieldset>
            <legend className="label">ปัญหาที่พบ</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(TICKET_TOPICS).map(([k, label]) => (
                <label
                  key={k}
                  className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50"
                >
                  <input type="radio" name="topic" value={k} required className="h-4 w-4 accent-brand-600" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label className="label" htmlFor="body">
              รายละเอียด
            </label>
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
            <p className="mt-1 text-xs text-slate-500">แนะนำให้แนบภาพหน้าจอที่ขึ้น error{many ? " · รูปและรายละเอียดจะแนบไปกับทุกชิ้นที่เลือก" : ""}</p>
          </div>
          {actionData?.error && <Alert kind="error">{actionData.error}</Alert>}
          <button className="btn-primary w-full" disabled={busy}>
            {busy ? "กำลังส่ง…" : many ? `ส่งเรื่องแจ้งปัญหา ${items.length} ชิ้น` : "ส่งเรื่องแจ้งปัญหา"}
          </button>
        </Form>
      )}
    </div>
  );
}
