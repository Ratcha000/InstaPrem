import { formatDate } from "./ui";

type Message = { id: number; sender: "customer" | "admin" | "system"; body: string; images: string[]; createdAt: number };

/** เธรดข้อความของเรื่องแจ้งปัญหา — ข้อความของฝั่งผู้ดูอยู่ด้านขวา */
export function TicketThread({ messages, viewer }: { messages: Message[]; viewer: "customer" | "admin" }) {
  return (
    <ol className="space-y-3">
      {messages.map((m) => {
        if (m.sender === "system") {
          return (
            <li key={m.id} className="mx-auto max-w-md whitespace-pre-line rounded-xl bg-slate-100 px-4 py-2 text-center text-sm text-slate-700">
              {m.body}
              <div className="mt-1 text-[11px] text-slate-400">{formatDate(m.createdAt, true)}</div>
            </li>
          );
        }
        const mine = m.sender === viewer;
        const who = m.sender === "admin" ? (viewer === "admin" ? "ทีมงาน" : "เจ้าหน้าที่ร้าน") : viewer === "customer" ? "คุณ" : "ลูกค้า";
        return (
          <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-sm ${mine ? "rounded-br-md bg-brand-600 text-white" : "rounded-bl-md border border-slate-200 bg-white"}`}>
              <div className={`mb-1 text-xs font-semibold ${mine ? "text-brand-100" : "text-slate-500"}`}>{who}</div>
              <div className="whitespace-pre-line break-words">{m.body}</div>
              {m.images.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {m.images.map((key) => (
                    <a key={key} href={`/ticket-img/${key}`} target="_blank" rel="noreferrer">
                      <img src={`/ticket-img/${key}`} alt="รูปแนบ" loading="lazy" className="h-24 w-24 rounded-lg bg-slate-100 object-cover" />
                    </a>
                  ))}
                </div>
              )}
              <div className={`mt-1 text-right text-[11px] ${mine ? "text-brand-100" : "text-slate-400"}`}>{formatDate(m.createdAt, true)}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
