/** กติการหัสผ่านลูกค้า (ใช้ได้ทั้ง server และ browser) */
export const PASSWORD_MIN = 8;

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `รหัสผ่านต้องยาวอย่างน้อย ${PASSWORD_MIN} ตัวอักษร`;
  if (password.length > 128) return "รหัสผ่านยาวเกินไป";
  return null;
}
