import { GoogleButton } from "./ui";
import { Ornament } from "./xmas";

/** กรอบหน้า login / สมัคร / ลืมรหัสผ่าน */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-4 md:py-10">
      <h1 className="text-2xl font-bold">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      <div className="card relative mt-5 space-y-4 p-5">
        <Ornament name="candy" className="absolute -right-2 -top-10 h-auto w-8 rotate-12" />
        {children}
      </div>
    </div>
  );
}

export function GoogleSection({ enabled, next }: { enabled: boolean; next: string }) {
  if (!enabled) return null;
  return (
    <>
      <GoogleButton next={next} />
      <div className="flex items-center gap-3 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />หรือใช้อีเมล<span className="h-px flex-1 bg-slate-200" />
      </div>
    </>
  );
}
