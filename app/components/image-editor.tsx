import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { clampView, coverScale, cropRect, zoomAround, type View } from "~/lib/crop";

/**
 * ปรับตำแหน่ง/ซูมรูปก่อนอัปโหลด (ครอปตามสัดส่วนที่หน้าร้านแสดงจริง)
 * - คอม: ลากเมาส์เพื่อขยับ · หมุนล้อเมาส์ / pinch บน trackpad เพื่อซูม · ดับเบิลคลิก = ซูมเข้า
 * - มือถือ: ลากนิ้วเพื่อขยับ · ถ่างสองนิ้วเพื่อซูม · แตะสองครั้ง = ซูมเข้า
 * - ทุกเครื่อง: แถบเลื่อนซูม + ปุ่ม − / + / รีเซ็ต · คีย์บอร์ด: ลูกศร = ขยับ, + / − = ซูม
 */

const MAX_ZOOM = 6; // ซูมได้สูงสุดกี่เท่าของขนาดเต็มกรอบ

export type EditorOptions = {
  /** กว้าง / สูง ของกรอบ เช่น 4/3, 1 */
  aspect: number;
  /** ด้านยาวสุดของไฟล์ที่ได้ (px) */
  maxSize: number;
  /** แสดงขอบมุมมนแบบไอคอนแอป (สำหรับโลโก้) */
  rounded?: boolean;
};

export function ImageEditor({
  file,
  aspect,
  maxSize,
  rounded,
  onDone,
  onCancel,
}: EditorOptions & { file: File; onDone: (out: File) => void; onCancel: () => void }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // โหลดรูป
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => setImg(el);
    el.onerror = () => setError("เปิดไฟล์รูปนี้ไม่ได้ ลองเลือกรูปอื่น");
    el.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // วัดขนาดกรอบ (เปลี่ยนเมื่อหมุนจอ/ย่อหน้าต่าง)
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const size = img ? { w: img.naturalWidth, h: img.naturalHeight } : { w: 1, h: 1 };
  const minScale = img && box.w ? coverScale(size, box) : 1;
  const maxScale = minScale * MAX_ZOOM;

  /** บังคับให้รูปเต็มกรอบเสมอ (ไม่มีขอบว่าง) */
  const clamp = useCallback(
    (v: View): View => (img ? clampView(v, { w: img.naturalWidth, h: img.naturalHeight }, box, minScale, maxScale) : v),
    [img, box, minScale, maxScale],
  );

  const reset = useCallback(() => {
    if (!img || !box.w) return;
    const s = minScale;
    setView({ s, x: (box.w - img.naturalWidth * s) / 2, y: (box.h - img.naturalHeight * s) / 2 });
  }, [img, box, minScale]);

  // เริ่มต้น / เมื่อขนาดกรอบเปลี่ยน → จัดกลางพอดีกรอบ
  useEffect(reset, [reset]);

  /** ซูมโดยให้จุด (px, py) ในกรอบอยู่กับที่ */
  const zoomAt = useCallback(
    (nextScale: number, px = box.w / 2, py = box.h / 2) =>
      setView((v) => {
        const s = Math.min(maxScale, Math.max(minScale, nextScale));
        return clamp(zoomAround(v, s, px, py));
      }),
    [box, clamp, minScale, maxScale],
  );

  /* ---------- ลาก / pinch ด้วย Pointer Events (เมาส์ + นิ้ว + ปากกา) ---------- */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  const moved = useRef(false);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = frameRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    frameRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    moved.current = false;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = local(e);
    const pts = [...pointers.current.entries()];
    if (pts.length === 1) {
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved.current = true;
      setView((v) => clamp({ ...v, x: v.x + dx, y: v.y + dy }));
    } else if (pts.length === 2) {
      moved.current = true;
      const other = pts.find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(cur.x - other.x, cur.y - other.y);
      // จุดกึ่งกลางระหว่างสองนิ้ว: ซูมรอบจุดนี้ + ขยับตามการเลื่อนของจุดกึ่งกลาง
      const mid0 = { x: (prev.x + other.x) / 2, y: (prev.y + other.y) / 2 };
      const mid1 = { x: (cur.x + other.x) / 2, y: (cur.y + other.y) / 2 };
      setView((v) => {
        const s = Math.min(maxScale, Math.max(minScale, before > 0 ? (v.s * after) / before : v.s));
        return clamp(zoomAround(v, s, mid0.x, mid0.y, mid1.x, mid1.y));
      });
    }
    pointers.current.set(e.pointerId, cur);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (!p || moved.current || pointers.current.size) return;
    // แตะ/คลิกสองครั้งติดกัน → ซูมเข้า 2 เท่า (ถ้าซูมเกือบสุดแล้ว → กลับขนาดพอดีกรอบ)
    const now = Date.now();
    const t = lastTap.current;
    if (now - t.t < 300 && Math.hypot(p.x - t.x, p.y - t.y) < 30) {
      lastTap.current = { t: 0, x: 0, y: 0 };
      if (view.s >= maxScale * 0.95) reset();
      else zoomAt(view.s * 2, p.x, p.y);
    } else lastTap.current = { t: now, x: p.x, y: p.y };
  };

  // ล้อเมาส์ / pinch บน trackpad (ต้องเป็น non-passive เพื่อกันหน้าเลื่อน)
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      setView((v) => {
        const s = Math.min(maxScale, Math.max(minScale, v.s * factor));
        return clamp(zoomAround(v, s, e.clientX - r.left, e.clientY - r.top));
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [clamp, minScale, maxScale]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 10;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      setView((v) => clamp({ ...v, x: v.x + dx, y: v.y + dy }));
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomAt(view.s * 1.2);
    } else if (e.key === "-") {
      e.preventDefault();
      zoomAt(view.s / 1.2);
    }
  };

  // Esc = ยกเลิก
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onCancel]);

  // ล็อกการเลื่อนหน้าเว็บระหว่างแก้รูป
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  /** วาดเฉพาะส่วนที่อยู่ในกรอบลง canvas → WebP */
  async function save() {
    if (!img || !box.w) return;
    setBusy(true);
    try {
      const c = cropRect(view, box, maxSize);
      const canvas = document.createElement("canvas");
      canvas.width = c.outW;
      canvas.height = c.outH;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, c.outW, c.outH);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.88));
      if (!blob) throw new Error("toBlob failed");
      onDone(new File([blob], "image.webp", { type: "image/webp" }));
    } catch {
      setError("บันทึกรูปไม่สำเร็จ ลองใหม่อีกครั้ง");
      setBusy(false);
    }
  }

  const pct = maxScale > minScale ? ((view.s - minScale) / (maxScale - minScale)) * 100 : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/70 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="ปรับตำแหน่งและซูมรูป">
      <div className="flex max-h-dvh w-full flex-col gap-3 rounded-t-3xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-lg sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">ปรับตำแหน่งรูป</h2>
          <button type="button" onClick={onCancel} className="btn-ghost min-h-9 px-3 text-sm">ยกเลิก</button>
        </div>

        <div
          ref={frameRef}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="relative mx-auto cursor-grab touch-none select-none overflow-hidden rounded-xl bg-slate-100 outline-none focus-visible:ring-2 focus-visible:ring-brand-500 active:cursor-grabbing"
          // กว้างเต็มที่ แต่ไม่สูงเกิน 60% ของจอ (มือถือแนวนอน) โดยคงสัดส่วนไว้
          style={{ aspectRatio: String(aspect), width: `min(100%, calc(60dvh * ${aspect}))` }}
          aria-label="พื้นที่รูป: ลากเพื่อขยับ ใช้ล้อเมาส์หรือสองนิ้วเพื่อซูม ปุ่มลูกศรเพื่อขยับ"
        >
          {img && (
            <img
              src={img.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute left-0 top-0 max-w-none origin-top-left will-change-transform"
              style={{
                width: img.naturalWidth,
                height: img.naturalHeight,
                transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.s})`,
              }}
            />
          )}
          {!img && !error && <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">กำลังโหลดรูป…</div>}
          {/* เส้นช่วยจัดองค์ประกอบ (กฎสามส่วน) */}
          <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-40">
            {Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/70" />)}
          </div>
          {/* โลโก้: แสดงขอบมุมมนแบบที่หน้าร้านใช้ */}
          {rounded && <div className="pointer-events-none absolute inset-0 rounded-[22%] shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />}
        </div>

        <div className="flex items-center gap-3">
          <button type="button" onClick={() => zoomAt(view.s / 1.25)} className="btn-outline h-10 min-h-10 w-10 px-0 text-lg" aria-label="ซูมออก">−</button>
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={pct}
            onChange={(e) => zoomAt(minScale + ((maxScale - minScale) * Number(e.target.value)) / 100)}
            className="h-2 flex-1 cursor-pointer accent-brand-600"
            aria-label="ระดับการซูม"
          />
          <button type="button" onClick={() => zoomAt(view.s * 1.25)} className="btn-outline h-10 min-h-10 w-10 px-0 text-lg" aria-label="ซูมเข้า">+</button>
        </div>
        <p className="text-center text-xs text-slate-500">
          ลากเพื่อขยับ · ถ่างสองนิ้ว / หมุนล้อเมาส์เพื่อซูม · แตะสองครั้งเพื่อซูมเข้า
        </p>
        {error && <p className="text-center text-sm text-rose-600">{error}</p>}

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={reset} className="btn-outline" disabled={!img || busy}>รีเซ็ต</button>
          <button type="button" onClick={save} className="btn-primary" disabled={!img || busy}>{busy ? "กำลังบันทึก…" : "ใช้รูปนี้"}</button>
        </div>
      </div>
    </div>
  );
}
