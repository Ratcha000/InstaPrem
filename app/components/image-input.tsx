import { useEffect, useMemo, useRef, useState } from "react";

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

async function toWebp(file: File, maxSize: number): Promise<File> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSize / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.85));
    if (blob) return new File([blob], "image.webp", { type: "image/webp" });
  } catch {
    /* ใช้ไฟล์เดิม */
  }
  return file;
}

/** แนบรูปได้หลายรูป (ย่อเป็น WebP ก่อนอัปโหลด) · แตะรูปเพื่อลบ */
export function MultiImageInput({ name, max = 3, maxSize = 1600 }: { name: string; max?: number; maxSize?: number }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // ให้ <input> ที่ส่งไปกับฟอร์มมีไฟล์ตรงกับที่แสดง
  useEffect(() => {
    if (!inputRef.current) return;
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    inputRef.current.files = dt.files;
  }, [files]);

  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  return (
    <div className="flex flex-wrap gap-2">
      {previews.map((src, i) => (
        <button
          key={src}
          type="button"
          onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}
          className="group relative h-20 w-20 overflow-hidden rounded-xl border border-slate-200"
          aria-label="ลบรูปนี้"
        >
          <img src={src} alt="" className="h-full w-full object-cover" />
          <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">ลบ</span>
        </button>
      ))}
      {files.length < max && (
        <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-[11px] text-slate-500 hover:border-brand-500">
          {busy ? "กำลังย่อ…" : <><span className="text-2xl leading-none">+</span>เพิ่มรูป</>}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={async (e) => {
              const picked = [...(e.currentTarget.files ?? [])].slice(0, max - files.length);
              e.currentTarget.value = "";
              if (!picked.length) return;
              setBusy(true);
              const converted = await Promise.all(picked.map((f) => toWebp(f, maxSize)));
              setBusy(false);
              setFiles((fs) => [...fs, ...converted].slice(0, max));
            }}
          />
        </label>
      )}
      <input ref={inputRef} type="file" name={name} multiple className="hidden" tabIndex={-1} aria-hidden="true" />
    </div>
  );
}
