import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import "./app.css";
// สี/ฟอนต์เฉพาะร้าน (shops/<SHOP>/theme.css) — ว่างถ้า build แบบปกติ
import "virtual:shop-theme";

export const links: Route.LinksFunction = () => [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;500;600;700&display=swap",
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#6d28d9" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let message = "เกิดข้อผิดพลาด";
  let details = "ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "ไม่พบหน้านี้" : `ข้อผิดพลาด ${error.status}`;
    details =
      error.status === 404
        ? "หน้าที่คุณต้องการอาจถูกย้ายหรือไม่มีอยู่"
        : typeof error.data === "string"
          ? error.data
          : error.statusText || details;
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="mx-auto max-w-lg p-6 pt-20 text-center">
      <h1 className="text-2xl font-bold">{message}</h1>
      <p className="mt-2 text-slate-600">{details}</p>
      <a href="/" className="btn-primary mt-6">
        กลับหน้าแรก
      </a>
      {stack && (
        <pre className="mt-6 overflow-x-auto rounded-xl bg-slate-900 p-4 text-left text-xs text-slate-100">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
