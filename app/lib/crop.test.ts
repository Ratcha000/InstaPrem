import { describe, expect, it } from "vitest";
import { clampView, coverScale, cropRect, zoomAround } from "./crop";

const img = { w: 4000, h: 2000 }; // รูปแนวนอน 2:1
const box = { w: 400, h: 300 }; // กรอบ 4:3

describe("crop math", () => {
  it("cover scale fills the frame", () => {
    expect(coverScale(img, box)).toBe(0.15); // สูงพอดี 300px, กว้าง 600px (ล้นซ้ายขวา)
  });

  it("clamps zoom range and never leaves empty space", () => {
    const min = 0.15;
    expect(clampView({ s: 0.01, x: 0, y: 0 }, img, box, min, min * 6).s).toBe(min);
    expect(clampView({ s: 9, x: 0, y: 0 }, img, box, min, min * 6).s).toBeCloseTo(0.9);
    // ลากเกินขอบขวา/ซ้าย → ถูกดึงกลับ
    expect(clampView({ s: min, x: 50, y: 0 }, img, box, min, 1).x).toBe(0);
    expect(clampView({ s: min, x: -999, y: 0 }, img, box, min, 1).x).toBe(400 - 600);
    expect(clampView({ s: min, x: 0, y: 40 }, img, box, min, 1).y).toBe(0);
  });

  it("zooms around a fixed point", () => {
    const v = { s: 0.15, x: -100, y: 0 };
    const z = zoomAround(v, 0.3, 200, 150);
    // จุดของรูปที่อยู่ใต้ (200,150) ต้องยังอยู่ที่เดิม
    expect((200 - v.x) / v.s).toBeCloseTo((200 - z.x) / z.s);
    expect((150 - v.y) / v.s).toBeCloseTo((150 - z.y) / z.s);
  });

  it("pinch can also move the anchor", () => {
    const v = { s: 0.15, x: -100, y: 0 };
    const z = zoomAround(v, 0.15, 200, 150, 230, 150); // ไม่ซูม แค่เลื่อน 30px
    expect(z.x).toBeCloseTo(-70);
  });

  it("crops the visible region without upscaling", () => {
    const c = cropRect({ s: 0.15, x: -100, y: 0 }, box, 1200);
    expect(c.sx).toBeCloseTo(666.67, 1);
    expect(c.sw).toBeCloseTo(2666.67, 1);
    expect(c.sh).toBe(2000);
    expect([c.outW, c.outH]).toEqual([1200, 900]); // ย่อให้ด้านยาว = 1200 คง 4:3
    const zoomed = cropRect({ s: 3, x: -6000, y: -3000 }, box, 1200); // ซูมมาก ส่วนที่เห็นเล็กกว่า 1200
    expect([zoomed.outW, zoomed.outH]).toEqual([133, 100]); // ไม่ขยายเกินจริง
  });
});
