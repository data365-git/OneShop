import { describe, expect, it } from "vitest";
import { clientScope, isClientScoped, withClientScope, WALK_IN_NAME } from "@/lib/client-scope";
import { mapLink } from "@/lib/courier";

const seller = { id: "u-seller", role: "SOTUVCHI", permissions: ["clients.read"] };
const boss = { id: "u-boss", role: "RAHBAR", permissions: ["*"] };

describe("clientScope: sotuvchi faqat o'z mijozlarini ko'radi", () => {
  it("sotuvchi/kassir/menejer: ownerId = o'zi yoki egasiz (null)", () => {
    for (const role of ["SOTUVCHI", "SELLER", "MANAGER"]) {
      expect(clientScope({ id: "u1", role, permissions: ["clients.read"] })).toEqual({ AND: [{ OR: [{ ownerId: "u1" }, { ownerId: null }] }] });
      expect(isClientScoped({ id: "u1", role })).toBe(true);
    }
  });
  it("rahbar, admin, buxgalter cheklanmaydi", () => {
    for (const role of ["RAHBAR", "SUPER_ADMIN", "ADMIN", "BUXGALTER", "OMBORCHI"]) {
      expect(clientScope({ id: "x", role, permissions: ["clients.read"] })).toEqual({});
    }
    expect(clientScope(null)).toEqual({});
  });
  it("sotuvchi rolida '*' ruxsat bo'lsa (maxsus rol) cheklanmaydi", () => {
    expect(clientScope({ id: "u1", role: "SOTUVCHI", permissions: ["*"] })).toEqual({});
  });
  it("tanlagichlar uchun Mehmon mijoz ham kiradi, ro'yxatda kirmaydi", () => {
    expect(clientScope(seller)).toEqual({ AND: [{ OR: [{ ownerId: "u-seller" }, { ownerId: null }] }] });
    expect(clientScope(seller, { withWalkIn: true })).toEqual({
      AND: [{ OR: [{ ownerId: "u-seller" }, { ownerId: null }, { name: WALK_IN_NAME, type: "CLIENT" }] }],
    });
  });
  it("withClientScope: qidiruvdagi OR bilan to'qnashmaydi (AND)", () => {
    const where = { type: "CLIENT" as const, OR: [{ name: { contains: "a" } }] };
    expect(withClientScope(where, seller)).toEqual({ AND: [where, clientScope(seller)] });
    expect(withClientScope(where, boss)).toBe(where);
  });
});

describe("kuryer xarita havolasi", () => {
  it("lokatsiya bo'lsa nuqta, bo'lmasa manzil bo'yicha qidiruv, ikkisi ham yo'q - null", () => {
    expect(mapLink(41.3, 69.2, "x")).toBe("https://www.google.com/maps?q=41.3,69.2");
    expect(mapLink(null, null, "Toshkent, Chilonzor 5")).toBe("https://www.google.com/maps/search/?api=1&query=Toshkent%2C%20Chilonzor%205");
    expect(mapLink(null, undefined, "  ")).toBeNull();
    expect(mapLink(NaN, 69, null)).toBeNull();
  });
});
