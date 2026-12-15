import { describe, expect, it } from "vitest";
import { parseQty } from "@/lib/telegram-client-order";
import { intentOf } from "@/lib/bot/menus";

describe("botda miqdor", () => {
  it.each([
    ["5", 5], ["5 dona", 5], ["5 ta", 5], ["12ta", 12], ["2,5 kg", 2.5], ["2.5", 2.5], ["20 m2", 20], ["1 200", 1200],
    ["o'n ikkita", 12], ["o‘n ikki dona", 12], ["beshta", 5], ["bitta", 1], ["o'nta kerak", 10], ["yigirma beshta", 25],
    ["yuzta", 100], ["bir yuz ellikta bering", 150], ["to'rtta", 4], ["ikki yarim metr", 2.5], ["menga 7 ta kerak", 7], ["sakkizta dona", 8],
  ])("%s -> %d", (t, n) => expect(parseQty(t)).toBe(n));
  it.each(["salom", "o'n iki", "5 yoki 6 ta", "3x4", "ertaga keling", "besh kun keyin", "-5", "5-6 ta", "", "Chilonzor 5 kvartal 12 uy"])(
    "%s -> taxmin qilinmaydi", (t) => expect(parseQty(t)).toBeNull()
  );
});

describe("menyu tugmalari", () => {
  it("aniq mos kelsa tugma, o'xshash gap bo'lsa matn", () => {
    expect(intentOf("💳 Qarzim qancha?")).toMatch(/^(debt|balance)$/);
    expect(intentOf("📋 Bugungi yetkazishlar")).toBe("deliveries"); // eski klaviatura
    expect(intentOf("/start abc")).toBe("menu");
    expect(intentOf("Toshkent, Bugungi ko'cha 5")).toBeNull();
    expect(intentOf("Buyurtmalarim qachon keladi")).toBeNull();
  });
});
