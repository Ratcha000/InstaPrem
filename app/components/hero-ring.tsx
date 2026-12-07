import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { BRANDS, brandFor, categoryLogoUrl } from "~/lib/brands";
import type { HeroItem } from "./hero-scene";

type Category = { name: string; slug: string; icon: string | null };

/** การ์ดในวงแหวน: หมวดที่มีโลโก้ก่อน แล้วเติมด้วยโลโก้แบรนด์ให้ครบอย่างน้อย 8 ใบ */
export function heroItems(categories: Category[]): HeroItem[] {
  const out: HeroItem[] = [];
  for (const c of categories) {
    const image = categoryLogoUrl(c.icon, c.name, c.slug);
    if (!image) continue;
    out.push({ key: c.slug, image, href: `/products?cat=${encodeURIComponent(c.slug)}`, label: c.name, color: brandFor(c.name, c.slug)?.color ?? "#8b5cf6" });
  }
  let i = 0;
  while (out.length < 8 && i < 32) {
    const b = BRANDS[i % BRANDS.length];
    const cat = categories.find((c) => brandFor(c.name, c.slug)?.key === b.key);
    out.push({
      key: `${b.key}-${i}`,
      image: b.image,
      href: cat ? `/products?cat=${encodeURIComponent(cat.slug)}` : `/products?q=${encodeURIComponent(b.name)}`,
      label: b.name,
      color: b.color,
    });
    i++;
  }
  return out;
}

function supportsWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** ภาพนิ่ง/ลอยเบาๆ ด้วย CSS — แสดงก่อน 3D พร้อม และเป็นตัวสำรองเมื่อไม่มี WebGL */
function Fallback({ items, hidden }: { items: HeroItem[]; hidden: boolean }) {
  const shown = items.slice(0, 6);
  const spots = [
    "left-[8%] top-[14%]",
    "left-[40%] top-[4%]",
    "right-[8%] top-[18%]",
    "left-[14%] bottom-[14%]",
    "left-[44%] bottom-[6%]",
    "right-[10%] bottom-[16%]",
  ];
  return (
    <div className={`absolute inset-0 transition-opacity duration-700 ${hidden ? "opacity-0" : "opacity-100"}`} aria-hidden>
      {shown.map((it, i) => (
        <img
          key={it.key}
          src={it.image}
          alt=""
          width={96}
          height={96}
          className={`floaty absolute h-16 w-16 rounded-[22%] shadow-2xl ring-1 ring-white/20 sm:h-20 sm:w-20 lg:h-24 lg:w-24 ${spots[i]}`}
          style={{ "--r": `${(i % 2 ? 1 : -1) * (4 + i)}deg`, animationDelay: `${i * -0.9}s`, boxShadow: `0 20px 50px -12px ${it.color}99` } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

export function HeroRing({ categories }: { categories: Category[] }) {
  // ใช้เนื้อหาเป็น key กัน effect สร้างฉากใหม่เมื่อ array เปลี่ยน identity ตอน revalidate
  const catKey = JSON.stringify(categories);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => heroItems(categories), [catKey]);
  const host = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  navRef.current = navigate;
  const [ready, setReady] = useState(false);
  const [label, setLabel] = useState<string | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el || !items.length) return;
    if (!supportsWebGL()) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    // รอให้หน้าแสดงผลเสร็จก่อน แล้วค่อยโหลด three (chunk แยก)
    const idle = (cb: () => void) =>
      typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(cb, { timeout: 1200 }) : setTimeout(cb, 200);
    idle(() => {
      import("./hero-scene")
        .then(({ createHeroScene }) => {
          if (cancelled) return;
          const scene = createHeroScene({
            container: el,
            items,
            onSelect: (href) => navRef.current(href),
            onReady: () => !cancelled && setReady(true),
            onHover: (l) => !cancelled && setLabel(l),
            still,
          });
          dispose = scene.dispose;
        })
        .catch(() => {
          /* โหลดไม่ได้ → ใช้ภาพสำรองต่อไป */
        });
    });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [items]);

  return (
    <div className="relative h-full w-full">
      <Fallback items={items} hidden={ready} />
      <div
        ref={host}
        className={`absolute inset-0 cursor-grab transition-opacity duration-1000 [mask-image:linear-gradient(90deg,transparent,black_12%,black_92%,transparent)] ${ready ? "opacity-100" : "opacity-0"}`}
        role="img"
        aria-label="โลโก้แอปที่มีขาย"
      />
      <div
        className={`pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white ring-1 ring-white/20 backdrop-blur transition-opacity duration-300 ${label ? "opacity-100" : "opacity-0"}`}
      >
        {label ? `ดูสินค้า ${label}` : " "}
      </div>
    </div>
  );
}
