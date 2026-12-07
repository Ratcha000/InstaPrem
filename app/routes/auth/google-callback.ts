import { redirect } from "react-router";
import type { Route } from "./+types/google-callback";
import { eq } from "drizzle-orm";
import { getDb, schema } from "~/db/client.server";
import { createCustomerSession, getCustomer } from "~/lib/auth.server";
import { upsertGoogleCustomer } from "~/lib/customer.server";
import { clearGoogleFlow, finishGoogleLogin } from "~/lib/google-oauth.server";
import { safeNext } from "~/lib/safe-next";

/** Google ส่งกลับมาที่นี่หลังผู้ใช้เลือกบัญชี */
export async function loader({ request }: Route.LoaderArgs) {
  const headers = new Headers({ "Set-Cookie": await clearGoogleFlow() });
  const result = await finishGoogleLogin(request);
  if ("error" in result) {
    console.warn("google login:", result.error);
    return redirect("/login?error=google", { headers });
  }
  const { profile } = result;
  const next = safeNext(result.next);

  // login อยู่แล้ว = ผูก Google เข้ากับบัญชีปัจจุบัน (จากหน้าตั้งค่า)
  const current = await getCustomer(request);
  if (current) {
    const db = getDb();
    const [other] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.googleSub, profile.sub));
    if (other && other.id !== current.id) return redirect("/account/settings?error=google-linked", { headers });
    await db
      .update(schema.customers)
      .set({ googleSub: profile.sub, avatarUrl: current.avatarUrl ?? profile.picture })
      .where(eq(schema.customers.id, current.id));
    return redirect("/account/settings?ok=google", { headers });
  }

  const customer = await upsertGoogleCustomer(profile);
  if (!customer.isActive) return redirect("/login?error=inactive", { headers });
  headers.append("Set-Cookie", await createCustomerSession(customer.id));
  return redirect(next, { headers });
}
