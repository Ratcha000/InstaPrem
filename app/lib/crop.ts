/** คณิตศาสตร์ของตัวปรับรูป (ใช้ใน image-editor และ unit test) */

/** s = px บนจอต่อ 1 px ของรูป, (x, y) = ตำแหน่งมุมซ้ายบนของรูปในกรอบ */
export type View = { s: number; x: number; y: number };
export type Size = { w: number; h: number };

/** สเกลต่ำสุดที่รูปยังเต็มกรอบ (cover) */
export function coverScale(img: Size, box: Size): number {
  return Math.max(box.w / img.w, box.h / img.h);
}

/** จำกัดซูมในช่วง [min, max] และไม่ให้มีขอบว่างในกรอบ */
export function clampView(v: View, img: Size, box: Size, min: number, max: number): View {
  const s = Math.min(max, Math.max(min, v.s));
  return {
    s,
    x: Math.min(0, Math.max(box.w - img.w * s, v.x)),
    y: Math.min(0, Math.max(box.h - img.h * s, v.y)),
  };
}

/** เปลี่ยนสเกลเป็น s โดยให้จุด (px, py) ในกรอบชี้ที่จุดเดิมของรูป (ย้ายจุดยึดไป (qx, qy) ได้ สำหรับ pinch) */
export function zoomAround(v: View, s: number, px: number, py: number, qx = px, qy = py): View {
  return { s, x: qx - ((px - v.x) * s) / v.s, y: qy - ((py - v.y) * s) / v.s };
}

/** ส่วนของรูปจริงที่อยู่ในกรอบ + ขนาดไฟล์ผลลัพธ์ (ไม่ขยายเกินความละเอียดจริง) */
export function cropRect(v: View, box: Size, maxSize: number) {
  const sw = box.w / v.s;
  const sh = box.h / v.s;
  const f = Math.min(1, maxSize / Math.max(sw, sh));
  return { sx: -v.x / v.s, sy: -v.y / v.s, sw, sh, outW: Math.max(1, Math.round(sw * f)), outH: Math.max(1, Math.round(sh * f)) };
}
