/** template HTML แบบ escape อัตโนมัติ (ไม่ต้องใช้ React ในตัวกลาง) */

export class Html {
  constructor(readonly value: string) {}
  toString() {
    return this.value;
  }
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

function render(v: unknown): string {
  if (v instanceof Html) return v.value;
  if (Array.isArray(v)) return v.map(render).join("");
  if (v == null || v === false) return "";
  return esc(String(v));
}

export function html(strings: TemplateStringsArray, ...values: unknown[]) {
  let out = strings[0];
  values.forEach((v, i) => (out += render(v) + strings[i + 1]));
  return new Html(out);
}

export function page(title: string, body: Html, status = 200, headers: Record<string, string> = {}) {
  const doc = html`<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${title} · ศูนย์ควบคุมร้าน</title>
<style>
  :root { color-scheme: light; --b: #e2e8f0; --m: #64748b; --p: #4f46e5; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.5 system-ui, "Noto Sans Thai", sans-serif; background: #f8fafc; color: #0f172a; }
  header { background: #fff; border-bottom: 1px solid var(--b); padding: 12px 20px; display: flex; justify-content: space-between; align-items: center; }
  header a { color: inherit; text-decoration: none; font-weight: 700; }
  main { max-width: 1200px; margin: 0 auto; padding: 20px; display: grid; gap: 20px; }
  .card { background: #fff; border: 1px solid var(--b); border-radius: 12px; padding: 16px; }
  h1 { font-size: 20px; margin: 0; } h2 { font-size: 16px; margin: 0 0 12px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--b); vertical-align: top; }
  th { font-size: 12px; color: var(--m); font-weight: 600; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .muted { color: var(--m); font-size: 12px; }
  .bar { height: 6px; background: #f1f5f9; border-radius: 99px; overflow: hidden; margin-top: 4px; min-width: 80px; }
  .bar > i { display: block; height: 100%; background: var(--p); }
  .bar > i.warn { background: #f59e0b; } .bar > i.full { background: #ef4444; }
  .tag { display: inline-block; padding: 1px 8px; border-radius: 99px; font-size: 12px; background: #dcfce7; color: #166534; }
  .tag.bad { background: #fee2e2; color: #991b1b; } .tag.warn { background: #fef3c7; color: #92400e; }
  form.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; align-items: end; }
  label { display: grid; gap: 4px; font-size: 12px; color: var(--m); }
  input, select, textarea { font: inherit; padding: 8px 10px; border: 1px solid var(--b); border-radius: 8px; background: #fff; color: inherit; }
  button { font: inherit; padding: 8px 14px; border: 0; border-radius: 8px; background: var(--p); color: #fff; cursor: pointer; }
  button.ghost { background: #fff; color: inherit; border: 1px solid var(--b); }
  button.danger { background: #dc2626; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: end; }
  .key { font-family: ui-monospace, monospace; background: #f1f5f9; padding: 12px; border-radius: 8px; word-break: break-all; user-select: all; }
  .flash { background: #fef3c7; border: 1px solid #fde68a; }
  .err { color: #b91c1c; }
  a { color: var(--p); }
</style>
</head>
<body>
<header><a href="/admin">ศูนย์ควบคุมร้าน</a>${title !== "เข้าสู่ระบบ" ? html`<form method="post" action="/admin/logout"><button class="ghost">ออกจากระบบ</button></form>` : ""}</header>
<main>${body}</main>
</body>
</html>`;
  return new Response(doc.value, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      ...headers,
    },
  });
}
