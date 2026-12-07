/** โลโก้แอปที่ร้านเตรียมไว้ใน public/brand (ใช้ได้ทั้ง server และ browser) */
export type Brand = { key: string; name: string; image: string; color: string; match: RegExp };

export const BRANDS: Brand[] = [
  { key: "netflix", name: "Netflix", image: "/brand/netflix.webp", color: "#e50914", match: /netflix|เน็ตฟลิกซ์/i },
  { key: "disney", name: "Disney+", image: "/brand/disney.webp", color: "#3388ff", match: /disney|ดิสนีย์/i },
  { key: "iqiyi", name: "iQIYI", image: "/brand/iqiyi.webp", color: "#00cc4c", match: /iqiyi|อ้ายฉีอี้/i },
  { key: "viu", name: "Viu", image: "/brand/viu.webp", color: "#ffbf1f", match: /\bviu\b|^viu/i },
];

export function brandFor(...texts: (string | null | undefined)[]): Brand | null {
  for (const t of texts) {
    if (!t) continue;
    const b = BRANDS.find((x) => x.match.test(t));
    if (b) return b;
  }
  return null;
}

/** รูปโลโก้ของหมวด: ที่อัปโหลดเอง > โลโก้ที่ร้านเตรียมไว้ > null */
export function categoryLogoUrl(icon: string | null | undefined, ...names: (string | null | undefined)[]): string | null {
  if (icon?.startsWith("categories/")) return `/img/${icon}`;
  return brandFor(...names)?.image ?? null;
}
