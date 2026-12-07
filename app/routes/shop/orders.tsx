import { redirect } from "react-router";

/** หน้าเดิม "ตรวจสอบคำสั่งซื้อ" — ตอนนี้ดูได้ที่บัญชีของฉัน */
export function loader() {
  return redirect("/account");
}
