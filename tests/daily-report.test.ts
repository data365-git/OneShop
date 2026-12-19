import { describe, expect, it, vi } from "vitest";

const upsert = vi.fn();
const findUnique = vi.fn();
const sendMessage = vi.fn(async () => ({ message_id: 1 }));
vi.mock("@/lib/prisma", () => ({ prisma: { dailyReport: { upsert: (a: unknown) => upsert(a), findUnique: (a: unknown) => findUnique(a) } } }));
vi.mock("@/lib/telegram", () => ({ sendMessage: (...a: unknown[]) => sendMessage(...(a as [])), escape: (s: string) => s }));
vi.mock("@/lib/jobs/scheduler", () => ({ claimDay: vi.fn() }));
vi.mock("@/lib/debts", () => ({ clientDebts: vi.fn(), formatDebt: vi.fn() }));
vi.mock("@/lib/bot/menus", () => ({ staffKeyboard: { keyboard: [] } }));
vi.mock("@/lib/finance-voice", () => ({ noWriteText: () => "bloklangan" }));

import {
  DEFAULT_CONFIG,
  formatDailySummary,
  isDailyReportText,
  normalizeConfig,
  parseDailyReport,
  reportAck,
} from "@/lib/daily-report-core";
import { handleDailyReport, runDailyReportJob, tashkentHour, type JobDeps } from "@/lib/daily-report";

const TODAY = "2026-12-19";

describe("parseDailyReport", () => {
  it("to'liq hisobot: savdo, kassa, minus, qarz, qoldiq", () => {
    const p = parseDailyReport("Kunlik hisobot. Bozor. Savdo 5 million, kassa 3 million 200 ming, minus 150 ming, qarz 1 million, qoldiq 800 ming", TODAY);
    expect(p.values).toEqual({ salesTotal: 5_000_000, cash: 3_200_000, minus: 150_000, debt: 1_000_000, remainder: 800_000 });
    expect(p.place).toBe("bozor");
    expect(p.date).toBe(TODAY);
    expect(p.currency).toBe("UZS");
    expect(p.unclear).toEqual([]);
  });
  it("faqat ba'zi maydonlar", () => {
    const p = parseDailyReport("hisobot savdo 2 mln kassa 1 mln", TODAY);
    expect(p.values).toEqual({ salesTotal: 2_000_000, cash: 1_000_000 });
  });
  it("raqam bilan yozilgan summa va 'sex'", () => {
    const p = parseDailyReport("Hisobot sex. Savdo 4500000, qarz 250 000", TODAY);
    expect(p.values).toMatchObject({ salesTotal: 4_500_000, debt: 250_000 });
    expect(p.place).toBe("sex");
  });
  it("summasi aytilmagan maydon 'unclear' bo'ladi, boshqalar saqlanadi", () => {
    const p = parseDailyReport("hisobot savdo 3 million, kassa, qarz 100 ming", TODAY);
    expect(p.values).toEqual({ salesTotal: 3_000_000, debt: 100_000 });
    expect(p.unclear).toEqual(["cash"]);
  });
  it("'kecha' kechagi sanaga yoziladi", () => {
    expect(parseDailyReport("kecha uchun hisobot savdo 1 mln", TODAY).date).toBe("2026-12-18");
  });
  it("dollar valyutasi", () => {
    expect(parseDailyReport("hisobot savdo 500 dollar", TODAY).currency).toBe("USD");
  });
  it("kirill va apostrofli yozuv", () => {
    const p = parseDailyReport("Ҳисобот. Савдо 2 миллион, касса 1 миллион", TODAY);
    expect(p.values).toEqual({ salesTotal: 2_000_000, cash: 1_000_000 });
  });
  it("summa topilmasa values bo'sh", () => {
    expect(Object.keys(parseDailyReport("hisobot yuboraman", TODAY).values)).toHaveLength(0);
  });
});

describe("isDailyReportText", () => {
  it("faqat 'hisobot' bilan boshlangan xabar", () => {
    expect(isDailyReportText("Hisobot. Savdo 5 mln")).toBe(true);
    expect(isDailyReportText("kunlik hisobot savdo 1 mln")).toBe(true);
    expect(isDailyReportText("/hisobot")).toBe(true);
    expect(isDailyReportText("kassadan 500 ming transportga to'ladim")).toBe(false);
    expect(isDailyReportText("savdo hisobotini ko'rsat")).toBe(false);
  });
});

describe("handleDailyReport (xodimdan qabul)", () => {
  const staff = { id: "u1", name: "Bozor xodimi", canWrite: false, canRead: false };
  it("yozuv upsert qilinadi (bir xodim + bir kun = bitta yozuv), javobda 'qabul qilindi'", async () => {
    upsert.mockClear();
    sendMessage.mockClear();
    findUnique.mockResolvedValueOnce(null);
    await handleDailyReport(10, staff, "Hisobot bozor savdo 5 million kassa 3 million", "text");
    expect(upsert).toHaveBeenCalledTimes(1);
    const arg = upsert.mock.calls[0][0] as { where: { userId_reportDate: { userId: string; reportDate: Date } }; create: Record<string, unknown>; update: Record<string, unknown> };
    expect(arg.where.userId_reportDate.userId).toBe("u1");
    expect(arg.where.userId_reportDate.reportDate.toISOString()).toBe(`${TODAY}T00:00:00.000Z`.replace(TODAY, parseDailyReport("x", TODAY).date) || "");
    expect(arg.create).toMatchObject({ salesTotal: 5_000_000, cash: 3_000_000, source: "text" });
    expect(String((sendMessage.mock.calls[0] as unknown[])[1])).toContain("qabul qilindi");
  });
  it("qayta yuborilsa 'yangilandi'; aytilmagan maydon eski qiymatni o'chirmaydi", async () => {
    upsert.mockClear();
    sendMessage.mockClear();
    findUnique.mockResolvedValueOnce({ id: "r1" });
    await handleDailyReport(10, staff, "Hisobot qarz 100 ming", "voice");
    const arg = upsert.mock.calls[0][0] as { update: Record<string, unknown> };
    expect(arg.update).toMatchObject({ debt: 100_000, source: "voice" });
    expect(arg.update).not.toHaveProperty("salesTotal");
    expect(String((sendMessage.mock.calls[0] as unknown[])[1])).toContain("yangilandi");
  });
  it("summa yo'q bo'lsa yozilmaydi, yo'riqnoma yuboriladi", async () => {
    upsert.mockClear();
    sendMessage.mockClear();
    await handleDailyReport(10, staff, "hisobot", "text");
    expect(upsert).not.toHaveBeenCalled();
    expect(String((sendMessage.mock.calls[0] as unknown[])[1])).toContain("Kunlik hisobot");
  });
  it("bloklangan xodim yoza olmaydi", async () => {
    upsert.mockClear();
    await handleDailyReport(10, { ...staff, locked: true }, "hisobot savdo 1 mln", "text");
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("formatDailySummary", () => {
  const base = { date: TODAY, erpIn: { UZS: 1_000_000 }, erpOut: { UZS: 400_000, USD: 20 }, balances: { UZS: 12_000_000 }, clientDebtText: "3 000 000 so'm", missing: [] as string[] };
  it("xodimlar, jami, ERP, qarz bo'limlari", () => {
    const t = formatDailySummary({
      ...base,
      reports: [
        { name: "Ali", place: "bozor", currency: "UZS", salesTotal: 5_000_000, cash: 3_000_000, minus: 100_000, debt: null, remainder: 800_000 },
        { name: "Vali", place: "sex", currency: "UZS", salesTotal: 1_000_000, cash: null, minus: null, debt: 50_000, remainder: null },
      ],
      missing: ["Sardor"],
    });
    expect(t).toContain("19.12.2026");
    expect(t).toContain("Ali (bozor)");
    expect(t).toContain("Savdo: <b>6 000 000 so'm</b>");
    expect(t).toContain("Hisobot bermaganlar:</b> Sardor");
    expect(t).toContain("Chiqim: <b>400 000 so'm + 20 USD</b>");
    expect(t).toContain("3 000 000 so'm");
  });
  it("hisobot kelmagan kun ham xulosa chiqadi", () => {
    expect(formatDailySummary({ ...base, reports: [] })).toContain("hisobot kelmadi");
  });
  it("xodim ismidagi HTML belgilari chiqarib yuborilmaydi", () => {
    const t = formatDailySummary({ ...base, reports: [{ name: "<b>x</b>", place: null, currency: "UZS", salesTotal: 1, cash: null, minus: null, debt: null, remainder: null }] });
    expect(t).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
  it("reportAck: tushunilmagan maydon so'raladi", () => {
    const a = reportAck(parseDailyReport("hisobot savdo 3 mln, kassa", TODAY), false);
    expect(a).toContain("Kassa");
    expect(a).toContain("qayta yuboring");
  });
});

describe("normalizeConfig (noto'g'ri qiymatdan himoya)", () => {
  it("standart: yoqilgan, 21:00", () => {
    expect(normalizeConfig(undefined)).toEqual(DEFAULT_CONFIG);
  });
  it("soat chegaradan chiqsa standartga qaytadi, takroriy id olib tashlanadi", () => {
    expect(normalizeConfig({ hour: 25, reporterIds: ["a", "a", 5, "b"] })).toEqual({ enabled: true, hour: 21, reporterIds: ["a", "b"] });
    expect(normalizeConfig({ hour: 18.5 }).hour).toBe(21);
    expect(normalizeConfig({ enabled: false, hour: 0 })).toMatchObject({ enabled: false, hour: 0 });
  });
});

describe("runDailyReportJob: idempotent, tashqi cron uchun", () => {
  // 2026-12-19 21:30 Toshkent = 16:30 UTC
  const at = (utc: string) => new Date(utc);
  function mkDeps(over: Partial<JobDeps> = {}) {
    const claimed = new Set<string>();
    const deps: JobDeps & { sent: { chat: string; text: string }[] } = {
      sent: [],
      loadConfig: async () => ({ ...DEFAULT_CONFIG }),
      recipients: async () => ["111", "222"],
      claim: async (d) => (claimed.has(d) ? false : (claimed.add(d), true)),
      release: async (d) => void claimed.delete(d),
      build: async (d) => `xulosa ${d}`,
      send: async function (chat, text) {
        deps.sent.push({ chat, text });
        return true;
      },
      now: () => at("2026-12-19T16:30:00Z"),
      ...over,
    };
    return deps;
  }

  it("tashkentHour: UTC+5", () => {
    expect(tashkentHour(at("2026-12-19T16:30:00Z"))).toBe(21);
    expect(tashkentHour(at("2026-12-19T19:30:00Z"))).toBe(0);
  });
  it("soat 21 dan keyin rahbarlarga yuboradi", async () => {
    const d = mkDeps();
    const r = await runDailyReportJob({}, d);
    expect(r).toMatchObject({ status: "sent", sent: 2, recipients: 2, date: TODAY });
    expect(d.sent.map((s) => s.chat)).toEqual(["111", "222"]);
  });
  it("ikkinchi chaqiruv (cron har 15 daqiqada) dublikat yubormaydi", async () => {
    const d = mkDeps();
    await runDailyReportJob({}, d);
    const r2 = await runDailyReportJob({}, d);
    const r3 = await runDailyReportJob({}, d);
    expect(r2.status).toBe("already");
    expect(r3.status).toBe("already");
    expect(d.sent).toHaveLength(2);
  });
  it("parallel ikki chaqiruv: faqat bittasi yuboradi", async () => {
    const d = mkDeps();
    const [a, b] = await Promise.all([runDailyReportJob({}, d), runDailyReportJob({}, d)]);
    expect([a.status, b.status].sort()).toEqual(["already", "sent"]);
    expect(d.sent).toHaveLength(2);
  });
  it("soatdan oldin hech narsa qilmaydi va kunni band qilmaydi", async () => {
    const d = mkDeps({ now: () => at("2026-12-19T10:00:00Z") }); // 15:00 Toshkent
    const r = await runDailyReportJob({}, d);
    expect(r.status).toBe("skipped");
    expect(d.sent).toHaveLength(0);
    // keyin vaqt kelganda yuboriladi
    const later = mkDeps({ ...d, now: () => at("2026-12-19T16:00:00Z"), claim: d.claim, release: d.release });
    expect((await runDailyReportJob({}, later)).status).toBe("sent");
  });
  it("sozlanadigan soat: 18:00 bo'lsa 18:05 da ketadi", async () => {
    const d = mkDeps({ loadConfig: async () => ({ ...DEFAULT_CONFIG, hour: 18 }), now: () => at("2026-12-19T13:05:00Z") });
    expect((await runDailyReportJob({}, d)).status).toBe("sent");
  });
  it("force: soatni kutmaydi, lekin baribir kuniga bir marta", async () => {
    const d = mkDeps({ now: () => at("2026-12-19T05:00:00Z") });
    expect((await runDailyReportJob({ force: true }, d)).status).toBe("sent");
    expect((await runDailyReportJob({ force: true }, d)).status).toBe("already");
    expect((await runDailyReportJob({ force: true, resend: true }, d)).status).toBe("sent");
    expect(d.sent).toHaveLength(4);
  });
  it("o'chirilgan bo'lsa yubormaydi", async () => {
    const d = mkDeps({ loadConfig: async () => ({ ...DEFAULT_CONFIG, enabled: false }) });
    expect((await runDailyReportJob({}, d)).status).toBe("skipped");
  });
  it("rahbar Telegrami ulanmagan: no_recipients, kun band qilinmaydi", async () => {
    const d = mkDeps({ recipients: async () => [] });
    const r = await runDailyReportJob({}, d);
    expect(r.status).toBe("no_recipients");
    expect(r.reason).toMatch(/Telegram/);
  });
  it("hech kimga yetmasa kun belgisi qaytariladi: keyingi cron qayta urinadi", async () => {
    let ok = false;
    const d = mkDeps({ send: async () => ok });
    expect((await runDailyReportJob({}, d)).status).toBe("failed");
    ok = true;
    expect((await runDailyReportJob({}, d)).status).toBe("sent");
  });
  it("yig'ishda xato bo'lsa belgi qaytariladi va xato ko'tariladi", async () => {
    let boom = true;
    const d = mkDeps({
      build: async (day) => {
        if (boom) throw new Error("db");
        return `x ${day}`;
      },
    });
    await expect(runDailyReportJob({}, d)).rejects.toThrow("db");
    boom = false;
    expect((await runDailyReportJob({}, d)).status).toBe("sent");
  });
  it("bitta rahbarga yetmasa ham, qolganiga boradi", async () => {
    const d = mkDeps({ send: async (chat) => chat === "222" });
    const r = await runDailyReportJob({}, d);
    expect(r).toMatchObject({ status: "sent", sent: 1, recipients: 2 });
  });
  it("ertasi kuni yana yuboriladi", async () => {
    const d = mkDeps();
    await runDailyReportJob({}, d);
    const next = mkDeps({ ...d, now: () => at("2026-12-20T16:30:00Z"), claim: d.claim, release: d.release });
    const r = await runDailyReportJob({}, next);
    expect(r).toMatchObject({ status: "sent", date: "2026-12-20" });
  });
});

describe("rejalovchi tiki (ichki scheduler) idempotentligi", () => {
  const at = (utc: string) => new Date(utc);
  function mk(nowIso: string, claimed = new Set<string>()) {
    const sent: string[] = [];
    const deps: JobDeps = {
      loadConfig: async () => ({ ...DEFAULT_CONFIG }),
      recipients: async () => ["111"],
      claim: async (d) => (claimed.has(d) ? false : (claimed.add(d), true)),
      release: async (d) => void claimed.delete(d),
      build: async (d) => `x ${d}`,
      send: async (c) => (sent.push(c), true), // mock: haqiqiy Telegram yo'q
      now: () => at(nowIso),
    };
    return { deps, sent, claimed };
  }
  it("bir kunda ikki tik = bitta yuborish", async () => {
    const { resetDailyReportTick, dailyReportTick } = await import("@/lib/daily-report");
    resetDailyReportTick();
    const m = mk("2026-12-19T16:30:00Z");
    expect((await dailyReportTick(m.deps))?.status).toBe("sent");
    expect(await dailyReportTick(m.deps)).toBeNull();
    expect(m.sent).toHaveLength(1);
  });
  it("restart (xotira tozalandi) yoki ikkinchi replika: bazadagi belgi dublikatni to'xtatadi", async () => {
    const { resetDailyReportTick, dailyReportTick } = await import("@/lib/daily-report");
    resetDailyReportTick();
    const shared = new Set<string>();
    const a = mk("2026-12-19T16:30:00Z", shared);
    const b = mk("2026-12-19T16:35:00Z", shared);
    await dailyReportTick(a.deps);
    resetDailyReportTick(); // restart
    expect((await dailyReportTick(b.deps))?.status).toBe("already");
    expect(a.sent.length + b.sent.length).toBe(1);
  });
  it("soatdan oldin tik yubormaydi va keyin yuboradi; ertasi kuni yana", async () => {
    const { resetDailyReportTick, dailyReportTick } = await import("@/lib/daily-report");
    resetDailyReportTick();
    const shared = new Set<string>();
    expect((await dailyReportTick(mk("2026-12-19T10:00:00Z", shared).deps))?.status).toBe("skipped");
    expect((await dailyReportTick(mk("2026-12-19T16:10:00Z", shared).deps))?.status).toBe("sent");
    expect((await dailyReportTick(mk("2026-12-20T16:10:00Z", shared).deps))?.status).toBe("sent");
  });
  it("yuborib bo'lmasa (failed) xotira belgilanmaydi: keyingi tik qayta urinadi", async () => {
    const { resetDailyReportTick, dailyReportTick } = await import("@/lib/daily-report");
    resetDailyReportTick();
    const m = mk("2026-12-19T16:30:00Z");
    let ok = false;
    m.deps.send = async () => ok;
    expect((await dailyReportTick(m.deps))?.status).toBe("failed");
    ok = true;
    expect((await dailyReportTick(m.deps))?.status).toBe("sent");
  });
});
