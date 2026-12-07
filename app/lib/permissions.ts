/** สิทธิ์ของ admin (ใช้ได้ทั้งฝั่ง server และ browser) */
export const PERMISSION_GROUPS = [
  { key: "finance", label: "ยอดเงิน & รายงาน", desc: "ยอดขาย กราฟ สินค้าขายดี ส่งออก CSV", actions: ["view"] },
  { key: "orders", label: "ออเดอร์", desc: "ดูออเดอร์/สลิป · แก้ไข = ยืนยันรับเงิน, ยกเลิก", actions: ["view", "edit"] },
  { key: "products", label: "สินค้า & สต็อก", desc: "แก้ไข = เพิ่ม/แก้สินค้า, เพิ่มสต็อก, ดูรหัสในสต็อก", actions: ["view", "edit"] },
  { key: "categories", label: "หมวดหมู่", desc: "", actions: ["view", "edit"] },
  { key: "tickets", label: "แจ้งปัญหา", desc: "ดูเรื่องที่ลูกค้าแจ้ง · แก้ไข = ตอบกลับ, เปลี่ยนบัญชีใหม่, ปิดเรื่อง, ดูรหัสบัญชีที่มีปัญหา", actions: ["view", "edit"] },
  { key: "customers", label: "ลูกค้า", desc: "ดูรายชื่อและประวัติลูกค้า · แก้ไข = ระงับ/เปิดใช้บัญชี", actions: ["view", "edit"] },
  { key: "settings", label: "ตั้งค่าร้าน", desc: "รวมบัญชีรับเงิน", actions: ["view", "edit"] },
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number]["key"];
export type Permission = `${PermissionGroup}:${"view" | "edit"}`;

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) =>
  g.actions.map((a) => `${g.key}:${a}` as Permission),
);

export const ACTION_LABEL = { view: "ดู", edit: "แก้ไข" } as const;

/** ล้างค่าที่ไม่รู้จัก + ถ้ามี edit ต้องมี view ด้วย */
export function normalizePermissions(input: unknown): Permission[] {
  const arr = Array.isArray(input) ? input : [];
  const set = new Set(arr.filter((p): p is Permission => ALL_PERMISSIONS.includes(p as Permission)));
  for (const p of [...set]) if (p.endsWith(":edit")) set.add(p.replace(":edit", ":view") as Permission);
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}

export function parsePermissions(json: string | null | undefined): Permission[] {
  try {
    return normalizePermissions(JSON.parse(json ?? "[]"));
  } catch {
    return [];
  }
}

export function can(user: { role: string; permissions: readonly string[] }, perm: Permission | "master"): boolean {
  if (user.role === "master") return true;
  if (perm === "master") return false;
  return user.permissions.includes(perm);
}
