import { describe, expect, it } from "vitest";
import { looksLikePhone, phoneDigits, phoneMatches } from "@/lib/phone-search-core";
import { isBelowMin, minPriceUzs } from "@/lib/pos-calc";
import { COLUMN_KEYS, TX_COLUMNS } from "@/lib/finance-columns";
import { formatMoney, formatMoneyRounded } from "@/lib/utils";

describe("telefon qidiruvi (OS-133)", () => {
  it("probel, tire, +998 farqi e'tiborsiz", () => {
    const stored = "+998 91 234 56 78";
    for (const q of ["91 234", "912345678", "+998 91 234 56 78", "91-234-56-78", "0912345678", "998912345678", "(91) 234"]) {
      expect(phoneMatches(stored, q), q).toBe(true);
    }
    expect(phoneMatches(stored, "93 111")).toBe(false);
    expect(phoneMatches("+998901112233", "90 111 22")).toBe(true);
    expect(phoneMatches(null, "91")).toBe(false);
  });
  it("ism qidiruvi telefon deb hisoblanmaydi", () => {
    expect(looksLikePhone("Ismoilov")).toBe(false);
    expect(looksLikePhone("Ali 91")).toBe(false);
    expect(looksLikePhone("+998 91")).toBe(true);
    expect(phoneDigits("1")).toBe("");
  });
});

describe("kassa minimal narx (OS-224)", () => {
  it("so'm va dollar minimal narx", () => {
    expect(minPriceUzs(240000, "UZS", null)).toBe(240000);
    expect(minPriceUzs(10, "USD", 12700)).toBe(127000);
    expect(minPriceUzs(10, "USD", null)).toBeNull();
    expect(minPriceUzs(null, "UZS", null)).toBeNull();
    expect(minPriceUzs(0, "UZS", null)).toBeNull();
  });
  it("past narx ogohlantiriladi, teng yoki yuqori - yo'q", () => {
    expect(isBelowMin(235000, 240000)).toBe(true);
    expect(isBelowMin(240000, 240000)).toBe(false);
    expect(isBelowMin(245000, 240000)).toBe(false);
    expect(isBelowMin(0, 240000)).toBe(false);
    expect(isBelowMin(100, null)).toBe(false);
  });
});

describe("moliya jadvali ustunlari (OS-062/063/064)", () => {
  it("Sana, Summa, Tur birinchi uchta", () => {
    expect(COLUMN_KEYS.slice(0, 3)).toEqual(["date", "amount", "dir"]);
  });
  it("Raqam va Holat sukut yashirin, Summa ko'rinadi", () => {
    const hidden = (k: string) => TX_COLUMNS.find((c) => c.key === k)!.hidden;
    expect(hidden("number")).toBe(true);
    expect(hidden("status")).toBe(true);
    expect(hidden("amount")).toBe(false);
    expect(hidden("dir")).toBe(false);
  });
});

describe("katta summa yaxlitlash (OS-229)", () => {
  it("1 mln dan katta so'm qisqaradi, kichigi to'liq", () => {
    expect(formatMoneyRounded(100_100_000)).toBe("100,1 mln so'm");
    expect(formatMoneyRounded(2_500_000_000)).toBe("2,5 mlrd so'm");
    expect(formatMoneyRounded(-3_000_000)).toBe("-3 mln so'm");
    expect(formatMoneyRounded(245_000)).toBe(formatMoney(245_000));
    expect(formatMoneyRounded(1_500_000, "USD")).toBe("$1,500,000.00");
  });
});
