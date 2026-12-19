import { describe, expect, it } from "vitest";
import { currentYear, datePreset, datesLabel, matchQuarter, matchYear, quarterRange, validDates, yearRange } from "../src/lib/date-presets";
import { HELP_ARTICLES, HELP_SECTIONS, searchHelp } from "../src/lib/help-content";
import { HELP_TIPS } from "../src/lib/help-tips";
import { helpNotice } from "../src/lib/help-ticket";
import { ACCESS_GROUPS, defaultPermissionsForRole } from "../src/lib/permissions-core";
import { breadcrumbFor, NAV_GROUPS } from "../src/components/nav-items";

describe("sana tezkor tanlovlari", () => {
  it("kvartallar to'g'ri chegaralarga ega (kabisa yili ham)", () => {
    expect(quarterRange(2026, 1)).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(quarterRange(2026, 2)).toEqual({ from: "2026-04-01", to: "2026-06-30" });
    expect(quarterRange(2026, 3)).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(quarterRange(2026, 4)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(yearRange(2024)).toEqual({ from: "2024-01-01", to: "2024-12-31" });
  });
  it("oraliq qaysi kvartal/yil ekanini taniydi", () => {
    expect(matchQuarter(quarterRange(2025, 3))).toEqual({ year: 2025, quarter: 3 });
    expect(matchQuarter({ from: "2025-07-02", to: "2025-09-30" })).toBeNull();
    expect(matchYear(yearRange(2025))).toBe(2025);
    expect(matchYear(quarterRange(2025, 1))).toBeNull();
  });
  it("belgi matni", () => {
    expect(datesLabel("Sana", quarterRange(2026, 2))).toBe("Sana: 2-chorak 2026");
    expect(datesLabel("Sana", yearRange(2026))).toBe("Sana: 2026-yil");
    expect(datesLabel("Sana", { from: "2026-01-05", to: "2026-01-09" })).toBe("Sana: 05.01.2026 - 09.01.2026");
    expect(datesLabel("Sana", { from: "2026-01-05", to: "" })).toBe("Sana: 05.01.2026 dan");
  });
  it("dan > gacha noto'g'ri", () => {
    expect(validDates({ from: "2026-02-01", to: "2026-01-01" })).toBe(false);
    expect(validDates({ from: "", to: "2026-01-01" })).toBe(true);
  });
  it("bugun/hafta/oy Toshkent vaqti bilan (UTC+5)", () => {
    // 2026-12-19 21:00 UTC = 2026-12-20 02:00 Toshkent (yakshanba)
    const now = new Date("2026-12-19T21:00:00Z");
    expect(datePreset("today", now)).toEqual({ from: "2026-12-20", to: "2026-12-20" });
    expect(datePreset("week", now).from).toBe("2026-12-14");
    expect(datePreset("month", now).from).toBe("2026-12-01");
    expect(currentYear(new Date("2026-12-31T20:00:00Z"))).toBe(2027);
  });
});

describe("yordam bilimlar bazasi", () => {
  it("talab qilingan bo'limlar bor va har bo'limda maqola bor", () => {
    expect([...HELP_SECTIONS]).toEqual(["Buyurtma", "Kirim", "Kassa", "Moliya", "Xavfsizlik"]);
    for (const s of HELP_SECTIONS) expect(HELP_ARTICLES.some((a) => a.section === s)).toBe(true);
  });
  it("qidiruv", () => {
    expect(searchHelp("nakladnoy").map((a) => a.id)).toContain("order-print");
    expect(searchHelp("KURS tannarx").map((a) => a.id)).toContain("stock-in");
    expect(searchHelp("zzzxxx")).toEqual([]);
    expect(searchHelp("").length).toBe(HELP_ARTICLES.length);
  });
  it("matnlarda uzun tire yo'q", () => {
    const all = JSON.stringify([HELP_ARTICLES, HELP_TIPS]);
    expect(all.includes("\u2014")).toBe(false);
  });
  it("savol bildirishnomasi", () => {
    const n = helpNotice("Ali", { message: "x".repeat(400), pageUrl: "/moliya" });
    expect(n.title).toContain("Ali");
    expect(n.body).toContain("(sahifa: /moliya)");
    expect(n.short.length).toBe(303);
  });
});

describe("ruxsatlar va menyu", () => {
  it("CRM qatori va crm.* shablonlari yashirilgan", () => {
    expect(ACCESS_GROUPS.some((g) => g.key === "crm")).toBe(false);
    expect(defaultPermissionsForRole("SOTUVCHI").includes("crm.*")).toBe(false);
    expect(defaultPermissionsForRole("ADMIN").includes("crm.*")).toBe(false);
  });
  it("'Omborxona' so'zi menyuda va nonyo'lda yo'q, ombor bitta", () => {
    const labels = NAV_GROUPS.flatMap((g) => g.items.flatMap((i) => [i.label, ...(i.children ?? []).map((c) => c.label)]));
    expect(labels.some((l) => /omborxona/i.test(l))).toBe(false);
    expect(breadcrumbFor("/omborxona/prognoz").join(" / ")).toBe("Ombor / Prognoz");
    expect(breadcrumbFor("/omborxona")).toEqual(["Ombor"]);
  });
  it("ichki sahifalar (kontragentlar, davomat, xavfsizlik) chap menyuda bor", () => {
    const hrefs = NAV_GROUPS.flatMap((g) => g.items.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]));
    for (const h of ["/kontragentlar", "/xodimlar/davomat", "/xodimlar/oylik", "/sozlamalar/xavfsizlik", "/sozlamalar/xavfsizlik/jurnal", "/katalog", "/filiallar"])
      expect(hrefs).toContain(h);
  });
});
