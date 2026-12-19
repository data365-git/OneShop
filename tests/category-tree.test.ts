import { describe, expect, it } from "vitest";
import { categoryAndDescendantIds, flattenCategories } from "../src/lib/category-tree";

const cats = [
  { id: "a", parentId: null },
  { id: "b", parentId: "a" },
  { id: "c", parentId: "b" },
  { id: "d", parentId: "a" },
  { id: "x", parentId: null },
];

describe("categoryAndDescendantIds", () => {
  it("returns the id itself for a leaf", () => {
    expect(categoryAndDescendantIds(cats, "c")).toEqual(["c"]);
  });
  it("includes children and grandchildren", () => {
    expect(categoryAndDescendantIds(cats, "a").sort()).toEqual(["a", "b", "c", "d"]);
    expect(categoryAndDescendantIds(cats, "b").sort()).toEqual(["b", "c"]);
  });
  it("does not leak into siblings", () => {
    expect(categoryAndDescendantIds(cats, "x")).toEqual(["x"]);
  });
  it("survives a cycle", () => {
    const loop = [{ id: "p", parentId: "q" }, { id: "q", parentId: "p" }];
    expect(categoryAndDescendantIds(loop, "p").sort()).toEqual(["p", "q"]);
  });
  it("keeps unknown root id", () => {
    expect(categoryAndDescendantIds(cats, "zzz")).toEqual(["zzz"]);
  });
});

describe("flattenCategories", () => {
  it("orders parents before children with depth", () => {
    const shuffled = [cats[2], cats[4], cats[1], cats[0], cats[3]];
    const flat = flattenCategories(shuffled).map((c) => `${c.depth}:${c.id}`);
    expect(flat).toEqual(["0:x", "0:a", "1:b", "2:c", "1:d"]);
    expect(flat.indexOf("1:b")).toBeGreaterThan(flat.indexOf("0:a"));
    expect(flat.indexOf("2:c")).toBe(flat.indexOf("1:b") + 1);
    expect(flat).toHaveLength(5);
  });
  it("treats orphans as roots", () => {
    expect(flattenCategories([{ id: "o", parentId: "missing" }])).toEqual([{ id: "o", parentId: "missing", depth: 0 }]);
  });
});
