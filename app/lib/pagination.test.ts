import { describe, expect, it } from "vitest";
import { pageList } from "./pagination";

describe("pageList", () => {
  it("shows every page when few", () => {
    expect(pageList(1, 1)).toEqual([1]);
    expect(pageList(2, 4)).toEqual([1, 2, 3, 4]);
  });
  it("collapses the middle with gaps", () => {
    expect(pageList(1, 20)).toEqual([1, 2, 3, 4, "…", 20]);
    expect(pageList(10, 20)).toEqual([1, "…", 9, 10, 11, "…", 20]);
    expect(pageList(20, 20)).toEqual([1, "…", 17, 18, 19, 20]);
  });
  it("never repeats or goes out of range", () => {
    for (let pages = 1; pages <= 12; pages++)
      for (let page = 1; page <= pages; page++) {
        const nums = pageList(page, pages).filter((x): x is number => x !== "…");
        expect(new Set(nums).size).toBe(nums.length);
        expect(nums.every((n) => n >= 1 && n <= pages)).toBe(true);
        expect(nums).toContain(page);
      }
  });
});
