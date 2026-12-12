import { Link } from "react-router";
import type { Route } from "./+types/forgot";
import { googleEnabled } from "~/lib/google-oauth.server";
import { getSettings } from "~/lib/settings.server";
import { Alert, GoogleButton } from "~/components/ui";
import { AuthCard } from "~/components/auth-card";
import { shopUI } from "~/lib/shop-ui";

/** ลืมรหัสผ่าน — ไม่ส่งอีเมล: เข้าด้วย Google หรือขอลิงก์ตั้งรหัสใหม่จากร้าน */
export async function loader() {
  const s = await getSettings();
  return { google: googleEnabled(), contact: s.contactLine };
}

export function meta() {
  return [{ title: "ลืมรหัสผ่าน" }];
}

function Forgot({ loaderData }: Route.ComponentProps) {
  const { google, contact } = loaderData;
  return (
    <AuthCard title="ลืมรหัสผ่าน">
      {google && (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">
            <b>วิธีที่เร็วที่สุด:</b> ถ้าอีเมลของคุณเป็น Gmail (หรือบัญชี Google) เข้าสู่ระบบด้วย Google ได้เลย
            แล้วตั้งรหัสผ่านใหม่ในหน้า "ตั้งค่าบัญชี"
          </p>
          <GoogleButton next="/account/settings" />
        </div>
      )}
      <div className="space-y-2">
        <p className="text-sm text-slate-600">
          {google ? <b>หรือ</b> : null} ติดต่อร้านพร้อมแจ้งอีเมลที่ใช้สมัคร เจ้าหน้าที่จะส่ง <b>ลิงก์ตั้งรหัสผ่านใหม่</b> ให้ (ใช้ได้ 24 ชั่วโมง)
        </p>
        {contact ? <Alert kind="info">ติดต่อร้าน: <b>{contact}</b></Alert> : null}
      </div>
      <Link to="/login" className="block text-center text-sm text-slate-500">กลับไปหน้าเข้าสู่ระบบ</Link>
    </AuthCard>
  );
}

/** หน้าตาเฉพาะร้าน: shops/<SHOP>/forgot.tsx (ได้ props เดียวกัน + Default) */
export default shopUI("forgot", Forgot);
export type PageProps = Route.ComponentProps;
