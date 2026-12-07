import { redirect } from "react-router";
import type { Route } from "./+types/google";
import { startGoogleLogin } from "~/lib/google-oauth.server";
import { safeNext } from "~/lib/safe-next";

/** /auth/google?next=/checkout → ไปหน้าเลือกบัญชีของ Google */
export async function loader({ request }: Route.LoaderArgs) {
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  const start = await startGoogleLogin(request, next);
  if (!start) return redirect(`/login?error=google-off&next=${encodeURIComponent(next)}`);
  return redirect(start.url, { headers: { "Set-Cookie": start.cookie } });
}
