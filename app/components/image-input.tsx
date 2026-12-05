import { useState } from "react";

/** เลือกรูป → ย่อเป็น WebP ฝั่ง browser ก่อนอัปโหลด (ไฟล์เล็ก โหลดเร็ว) */
export function ImageInput({ name, current, maxSize = 1000 }: { name: string; current?: string | null; maxSize?: number }) {
  const [preview, setPreview] = useState<string | null>(current ?? null);
  return (
    <label className="flex cursor-pointer items-center gap-4">
      <span className="flex h-24 w-32 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400">
        {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : "เลือกรูป"}
      </span>
      <span className="text-sm text-slate-500">แตะเพื่อเลือกรูป (ระบบย่อขนาดให้อัตโนมัติ)</span>
      <input
        type="file"
        name={name}
        accept="image/*"
        className="sr-only"
        onChange={async (e) => {
          const input = e.currentTarget;
          const file = input.files?.[0];
          if (!file) return;
          try {
            const bmp = await createImageBitmap(file);
            const scale = Math.min(1, maxSize / Math.max(bmp.width, bmp.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(bmp.width * scale);
            canvas.height = Math.round(bmp.height * scale);
            canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.85));
            if (blob) {
              const dt = new DataTransfer();
              dt.items.add(new File([blob], "image.webp", { type: "image/webp" }));
              input.files = dt.files;
              setPreview(URL.createObjectURL(blob));
              return;
            }
          } catch {
            /* ใช้ไฟล์เดิม */
          }
          setPreview(URL.createObjectURL(file));
        }}
      />
    </label>
  );
}
