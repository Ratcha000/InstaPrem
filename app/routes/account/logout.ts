import { redirect } from "react-router";
import type { Route } from "./+types/logout";
import { destroyCustomerSession } from "~/lib/auth.server";

export async function action({ request }: Route.ActionArgs) {
  return redirect("/", { headers: { "Set-Cookie": await destroyCustomerSession(request) } });
}

export function loader() {
  return redirect("/account");
}
