import { useSyncExternalStore } from "react";

/** ตะกร้าเก็บใน localStorage (ราคา/สต็อกจริงดึงจาก server ทุกครั้ง) */
export type CartItem = { productId: number; qty: number };

const KEY = "cart:v1";
const listeners = new Set<() => void>();
let cache: CartItem[] | null = null;
const EMPTY: CartItem[] = [];

function read(): CartItem[] {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(v) ? v : [];
  } catch {
    cache = [];
  }
  return cache!;
}

function write(items: CartItem[]) {
  cache = items.filter((i) => i.qty > 0);
  localStorage.setItem(KEY, JSON.stringify(cache));
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      cache = null;
      listeners.forEach((l) => l());
    }
  });
}

export const cart = {
  add(productId: number, qty = 1, max = 10) {
    const items = [...read()];
    const found = items.find((i) => i.productId === productId);
    if (found) found.qty = Math.min(found.qty + qty, max);
    else items.push({ productId, qty: Math.min(qty, max) });
    write(items.map((i) => ({ ...i })));
  },
  set(productId: number, qty: number) {
    write(read().map((i) => (i.productId === productId ? { ...i, qty } : i)));
  },
  remove(productId: number) {
    write(read().filter((i) => i.productId !== productId));
  },
  clear() {
    write([]);
  },
};

export function useCart(): CartItem[] {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => EMPTY,
  );
}
