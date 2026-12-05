import { redirect } from "react-router";
import type { Route } from "./+types/logout";
import { destroyAdminSession } from "~/lib/auth.server";

export async function action({ request }: Route.ActionArgs) {
  return redirect("/admin/login", { headers: { "Set-Cookie": await destroyAdminSession(request) } });
}

export function loader() {
  return redirect("/admin");
}
