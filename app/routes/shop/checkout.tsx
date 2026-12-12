import { useMemo } from "react";
import { Form, Link, data, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/checkout";
import { requireCustomer } from "~/lib/auth.server";
import { publicConfig } from "~/lib/env.server";
import { useCart } from "~/lib/cart";
import { formatBaht } from "~/lib/money";
import { createOrder, parseCart } from "~/lib/orders.server";
import { clientIp, rateLimit } from "~/lib/rate-limit.server";
import { verifyTurnstile } from "~/lib/turnstile.server";
import { Alert, ProductImage, Turnstile } from "~/components/ui";
import { useCartQuote } from "./cart";
import { Icon } from "~/components/icons";
import { shopUI } from "~/lib/shop-ui";

export async function loader({ request }: Route.LoaderArgs) {
  const customer = await requireCustomer(request);
  const sp = new URL(request.url).searchParams;
  const buy = Number(sp.get("buy"));
  const qty = Math.min(Math.max(Number(sp.get("qty")) || 1, 1), 10);
  return {
    buyNow: Number.isInteger(buy) && buy > 0 ? { productId: buy, qty } : null,
    siteKey: publicConfig().turnstileSiteKey,
    email: customer.email,
  };
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

export function meta() {
  return [{ title: "ยืนยันคำสั่งซื้อ" }];
}

export async function action({ request }: Route.ActionArgs) {
  const customer = await requireCustomer(request);
  const form = await request.formData();
  const ip = clientIp(request);
  const lines = parseCart(form.get("items"));

  if (form.get("accept") !== "on") return data({ error: "กรุณายอมรับเงื่อนไขการใช้งาน" }, { status: 400 });
  if (!lines.length) return data({ error: "ไม่มีสินค้าในคำสั่งซื้อ" }, { status: 400 });
  if (!(await rateLimit(`order:${ip}`, 10, 600)) || !(await rateLimit(`order-c:${customer.id}`, 10, 600))) {
    return data({ error: "สร้างคำสั่งซื้อบ่อยเกินไป กรุณารอสักครู่" }, { status: 429 });
  }
  if (!(await verifyTurnstile(form.get("cf-turnstile-response") as string | null, ip))) {
    return data({ error: "ยืนยันว่าไม่ใช่บอทไม่สำเร็จ กรุณาลองใหม่" }, { status: 400 });
  }

  const result = await createOrder({ email: customer.email, customerId: customer.id, lines, ip });
  const fromCart = form.get("source") === "cart" ? "?clear=1" : "";
  // กดสั่งซื้อซ้ำ (ดับเบิลคลิก / ส่งฟอร์มซ้ำ) → ไปออเดอร์ที่เพิ่งสร้างแทน
  if (result.duplicate) return redirect(`/order/${result.duplicate.token}${fromCart}`);
  if ("error" in result) {
    const pending = (result.pending ?? []).map((p) => ({ code: p.code, token: p.token, total: p.total, expiresAt: p.expiresAt }));
    return data({ error: result.error, pending }, { status: 409 });
  }
  return redirect(`/order/${result.order.token}${fromCart}`);
}

function Checkout({ loaderData, actionData }: Route.ComponentProps) {
  const { buyNow, siteKey, email } = loaderData;
  const cartLines = useCart();
  const lines = useMemo(() => (buyNow ? [buyNow] : cartLines), [buyNow, cartLines]);
  const { items, loading } = useCartQuote(lines);
  const nav = useNavigation();
  const submitting = nav.state === "submitting";
  const total = items?.reduce((s, i) => s + i.lineTotal, 0) ?? 0;
  const overStock = items?.some((i) => i.qty > i.stock);

  if (!lines.length) {
    return (
      <div className="py-20 text-center">
        <p className="text-slate-500">ไม่มีสินค้าในคำสั่งซื้อ</p>
        <Link to="/products" className="btn-primary mt-6">เลือกซื้อสินค้า</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Steps step={1} />
      <h1 className="mb-4 text-xl font-bold">ยืนยันคำสั่งซื้อ</h1>

      <div className="card divide-y divide-slate-100">
        {(items ?? []).map((i) => (
          <div key={i.id} className="flex items-center gap-3 p-3">
            <ProductImage src={i.image} name={i.name} className="h-14 w-14 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 text-sm font-semibold">{i.name}</div>
              <div className="text-xs text-slate-500">
                {[i.durationDays ? `${i.durationDays} วัน` : null, i.screenInfo].filter(Boolean).join(" · ")}
              </div>
              <div className="text-xs text-slate-500">{formatBaht(i.price)} × {i.qty}</div>
              {i.qty > i.stock && <div className="text-xs font-medium text-rose-600">สต็อกไม่พอ (เหลือ {i.stock})</div>}
            </div>
            <div className="text-sm font-bold">{formatBaht(i.lineTotal)}</div>
          </div>
        ))}
        {loading && !items?.length && <div className="p-6 text-center text-slate-400">กำลังโหลด…</div>}
        <div className="flex justify-between p-4 text-lg font-bold">
          <span>ยอดที่ต้องชำระ</span>
          <span className="text-brand-700">{formatBaht(total)}</span>
        </div>
      </div>

      <Form method="post" className="card mt-4 space-y-4 p-4">
        <input type="hidden" name="items" value={JSON.stringify(lines)} />
        <input type="hidden" name="source" value={buyNow ? "buy" : "cart"} />
        <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
          <span className="text-slate-500">สั่งซื้อในบัญชี</span> <b>{email}</b>
          <p className="mt-0.5 text-xs text-slate-500">ได้รับรหัสทันทีหลังชำระเงิน และดูย้อนหลังได้ที่ "บัญชีของฉัน"</p>
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="accept" required className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" />
          <span>
            ฉันได้อ่านและยอมรับ{" "}
            <Link to="/terms" target="_blank" className="font-medium text-brand-700 underline">เงื่อนไขการใช้งาน</Link>
            {" "}และ{" "}
            <Link to="/privacy" target="_blank" className="font-medium text-brand-700 underline">นโยบายความเป็นส่วนตัว</Link>
          </span>
        </label>
        <Turnstile siteKey={siteKey} />
        {actionData?.error && (
          <Alert kind="error">
            {actionData.error}
            {"pending" in actionData && actionData.pending.length ? (
              <ul className="mt-2 space-y-1">
                {actionData.pending.map((p) => (
                  <li key={p.code}>
                    <Link to={`/order/${p.token}`} className="font-semibold underline">
                      {p.code} · {formatBaht(p.total)}
                    </Link>{" "}
                    — ไปชำระเงินหรือยกเลิก
                  </li>
                ))}
              </ul>
            ) : null}
          </Alert>
        )}
        <button className="btn-primary w-full" disabled={submitting || !items?.length || overStock}>
          {submitting ? "กำลังสร้างคำสั่งซื้อ…" : `ยืนยันและไปหน้าชำระเงิน ${formatBaht(total)}`}
        </button>
      </Form>
    </div>
  );
}

export function Steps({ step }: { step: 1 | 2 | 3 }) {
  const labels = ["ยืนยันคำสั่งซื้อ", "ชำระเงิน", "รับสินค้า"];
  return (
    <ol className="mb-6 flex items-center gap-2 text-xs md:text-sm">
      {labels.map((l, i) => (
        <li key={l} className="flex flex-1 items-center gap-2">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-bold ${
              i + 1 <= step ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-500"
            }`}
          >
            {i + 1 < step ? <Icon name="check" className="h-4 w-4" /> : i + 1}
          </span>
          <span className={i + 1 === step ? "font-semibold" : "text-slate-500"}>{l}</span>
          {i < 2 && <span className="h-px flex-1 bg-slate-200" />}
        </li>
      ))}
    </ol>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/checkout.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("checkout", Checkout);
export type PageProps = Route.ComponentProps;
