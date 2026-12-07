import { useEffect, useMemo, useRef, useState } from "react";
import { ImageEditor } from "./image-editor";

/**
 * เลือกรูป → ปรับตำแหน่ง/ซูมให้พอดีกรอบ → ได้ไฟล์ WebP ขนาดเล็ก
 * aspect = สัดส่วนที่หน้าร้านแสดงจริง (รูปสินค้า 4:3, โลโก้ 1:1)
 */
export function ImageInput({
  name,
  current,
  maxSize = 1200,
  aspect = 4 / 3,
  rounded = false,
}: {
  name: string;
  current?: string | null;
  maxSize?: number;
  aspect?: number;
  rounded?: boolean;
}) {
  const [preview, setPreview] = useState<string | null>(current ?? null);
  const [original, setOriginal] = useState<File | null>(null); // ไฟล์ต้นฉบับ (แก้ซ้ำได้โดยไม่เสียความคมชัด)
  const [editing, setEditing] = useState<File | null>(null);
  const [loadingCurrent, setLoadingCurrent] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (preview?.startsWith("blob:")) URL.revokeObjectURL(preview);
  }, [preview]);

  const apply = (out: File) => {
    const dt = new DataTransfer();
    dt.items.add(out);
    if (valueRef.current) valueRef.current.files = dt.files;
    setPreview(URL.createObjectURL(out));
    setEditing(null);
  };

  /** ปรับรูปเดิมที่อัปโหลดไว้แล้ว (ดึงจากเซิร์ฟเวอร์มาแก้) */
  const editCurrent = async () => {
    if (original) return setEditing(original);
    if (!current) return;
    setLoadingCurrent(true);
    try {
      const blob = await (await fetch(current)).blob();
      const f = new File([blob], "current", { type: blob.type || "image/webp" });
      setOriginal(f);
      setEditing(f);
    } finally {
      setLoadingCurrent(false);
    }
  };

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={() => (preview ? editCurrent() : pickRef.current?.click())}
        className={`flex shrink-0 items-center justify-center overflow-hidden border-2 border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400 ${
          rounded ? "h-24 w-24 rounded-[22%]" : "h-24 w-32 rounded-xl"
        }`}
        style={{ aspectRatio: String(aspect) }}
        aria-label={preview ? "ปรับตำแหน่งรูป" : "เลือกรูป"}
      >
        {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : "เลือกรูป"}
      </button>
      <div className="flex flex-col items-start gap-1.5">
        <button type="button" onClick={() => pickRef.current?.click()} className="btn-outline min-h-9 px-3 text-xs">
          {preview ? "เปลี่ยนรูป" : "เลือกรูป"}
        </button>
        {preview && (
          <button type="button" onClick={editCurrent} disabled={loadingCurrent} className="btn-ghost min-h-9 px-3 text-xs text-brand-700">
            {loadingCurrent ? "กำลังโหลด…" : "ขยับ / ซูมรูป"}
          </button>
        )}
        <span className="text-xs text-slate-400">ระบบย่อขนาดไฟล์ให้อัตโนมัติ</span>
      </div>

      {/* input สำหรับเลือกไฟล์ (ไม่ส่งไปกับฟอร์ม) */}
      <input
        ref={pickRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!f) return;
          setOriginal(f);
          setEditing(f);
        }}
      />
      {/* input ที่ส่งไปกับฟอร์มจริง = รูปที่ปรับแล้ว */}
      <input ref={valueRef} type="file" name={name} className="hidden" tabIndex={-1} aria-hidden="true" />

      {editing && (
        <ImageEditor
          file={editing}
          aspect={aspect}
          maxSize={maxSize}
          rounded={rounded}
          onDone={apply}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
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
