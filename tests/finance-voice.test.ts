import { describe, expect, it, vi } from "vitest";

// Server modullari tashqi xizmatlarga (baza, Telegram, auth) tegmasin
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/auth", () => ({ buildSession: vi.fn(), hasPermission: vi.fn() }));
vi.mock("@/lib/api", () => ({
  ApiError: class ApiError extends Error {
    status: number;
    code?: string;
    constructor(message: string, status = 400, code?: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
}));
vi.mock("@/lib/finance-options", () => ({ loadFinanceOptions: vi.fn() }));
vi.mock("@/lib/finance-notify", () => ({ notifyClientAboutPayment: vi.fn() }));
vi.mock("@/lib/gemini", () => ({ parseFinanceText: vi.fn(), isGeminiConfigured: () => false }));
vi.mock("@/lib/telegram", () => ({
  answerCallbackQuery: vi.fn(),
  editMessageText: vi.fn(),
  sendMessage: vi.fn(),
  escape: (s: string) => s,
}));

import {
  buildDraft,
  detectAmount,
  detectCurrency,
  detectDate,
  detectKind,
  norm,
  pickBest,
  similarity,
  draftText,
  draftKeyboard,
  type Draft,
  type Options,
} from "@/lib/finance-voice-core";
import { ApiError } from "@/lib/api";
import { confirmDraft, looksFinancial, type ConfirmDeps, type DraftRow } from "@/lib/finance-voice";

const options: Options = {
  accounts: [
    { id: "a-kassa", name: "Asosiy kassa", type: "CASH", currency: "UZS", isActive: true },
    { id: "a-bank", name: "Hamkorbank", type: "BANK", currency: "UZS", isActive: true },
    { id: "a-usd", name: "Dollar kassa", type: "CASH", currency: "USD", isActive: true },
    { id: "a-old", name: "Eski kassa", type: "CASH", currency: "UZS", isActive: false },
  ],
  categories: [
    { id: "c-xom", name: "Xom ashyo", type: "expense", archived: false, isSystem: false, subcategories: [{ id: "s-mato", name: "Mato", archived: false }] },
    { id: "c-trans", name: "Transport", type: "expense", archived: false, isSystem: false, subcategories: [] },
    { id: "c-sotuv", name: "Sotuv", type: "income", archived: false, isSystem: false, subcategories: [] },
    { id: "c-sys", name: "Bank / to'lov komissiyasi", type: "expense", archived: false, isSystem: true, subcategories: [] },
  ],
  counterparties: [
    { id: "p-karim", name: "Karim Ota", type: "SUPPLIER" },
    { id: "p-sardor1", name: "Sardor Aliyev", type: "CLIENT" },
    { id: "p-sardor2", name: "Sardor Karimov", type: "CLIENT" },
  ],
  departments: [{ id: "d-ish", name: "Ishlab chiqarish", isActive: true }],
};
const TODAY = "2026-12-10";

describe("summa", () => {
  it("raqam va so'zlar", () => {
    expect(detectAmount("Kassadan 500 ming so'm ta'minotchi Karimga to'ladim")).toBe(500_000);
    expect(detectAmount("chiqim 200000 transport")).toBe(200_000);
    expect(detectAmount("1 200 000 so'm tushdi")).toBe(1_200_000);
    expect(detectAmount("2 mln 300 ming so'm")).toBe(2_300_000);
    expect(detectAmount("1,5 million so'm")).toBe(1_500_000);
    expect(detectAmount("besh yuz ming so'm berdim")).toBe(500_000);
    expect(detectAmount("yarim million berdim")).toBe(500_000);
    expect(detectAmount("150 dollar xarajat")).toBe(150);
    expect(detectAmount("500k to'ladim")).toBe(500_000);
    // nuqta/vergul mingliklar ajratgichi bo'lganda 1000 marta xato bo'lmasin (ovozdan keladigan yozuv)
    expect(detectAmount("Заплатил 500.000 сумов с кассы")).toBe(500_000);
    expect(detectAmount("1.200.000 so'm tushdi")).toBe(1_200_000);
    expect(detectAmount("500,000 so'm to'ladim")).toBe(500_000);
    expect(detectAmount("2.500 dollar")).toBe(2500);
    // kasr: 1-2 raqam
    expect(detectAmount("Заплатил пятьсот тысяч сум")).toBe(500_000);
    expect(detectAmount("1.5 mln so'm")).toBe(1_500_000);
    expect(detectAmount("0,5 million")).toBe(500_000);
  });
  it("valyutali raqam asosiy, boshqa raqamlar emas", () => {
    expect(detectAmount("3 ta mijozdan 750 ming so'm oldim")).toBe(750_000);
  });
  it("summa yo'q bo'lsa null", () => {
    expect(detectAmount("salom, qalaysiz")).toBeNull();
  });
});

describe("valyuta, yo'nalish, sana", () => {
  it("valyuta aniq aytilgandagina, 'summa' so'zi valyuta emas", () => {
    expect(detectCurrency("150 dollar")).toBe("USD");
    expect(detectCurrency("100 yevro")).toBe("EUR");
    expect(detectCurrency("500 ming so'm")).toBe("UZS");
    expect(detectCurrency("summa 500 ming")).toBeNull();
  });
  it("kirim/chiqim", () => {
    expect(detectKind("Kassadan 500 ming ta'minotchiga to'ladim")).toBe("OUT");
    expect(detectKind("chiqim 200000 transport")).toBe("OUT");
    expect(detectKind("Mijozdan 3 million tushdi")).toBe("IN");
    expect(detectKind("kirim 1000000")).toBe("IN");
    expect(detectKind("Mato sotib oldim 2 million")).toBe("OUT");
    expect(detectKind("Mijoz pul berdi 1 million")).toBe("IN");
    expect(detectKind("2 million")).toBeNull();
  });
  it("sana", () => {
    expect(detectDate("kecha to'ladim", TODAY)).toBe("2026-12-09");
    expect(detectDate("bugun oldim", TODAY)).toBe(TODAY);
    expect(detectDate("05.12 da to'ladim", TODAY)).toBe("2026-12-05");
    expect(detectDate("hech narsa", TODAY)).toBeNull();
  });
});

describe("fuzzy moslashtirish", () => {
  it("kirill va qo'shimchalar", () => {
    expect(norm("Карим")).toBe("karim");
    expect(similarity("Karimga", "Karim Ota")).toBeGreaterThan(0.8);
    expect(similarity("Карим", "Karim Ota")).toBeGreaterThan(0.8);
    expect(similarity("Karimov", "Karim Ota")).toBeLessThan(0.8);
  });
  it("aniq, noaniq va topilmadi", () => {
    expect(pickBest("Karim", options.counterparties).status).toBe("match");
    const amb = pickBest("Sardor", options.counterparties);
    expect(amb.status).toBe("ambiguous");
    expect(pickBest("Aliyev Sardor", options.counterparties)).toMatchObject({ status: "match" });
    expect(pickBest("Bobur", options.counterparties).status).toBe("none");
    expect(pickBest("", options.counterparties).status).toBe("none");
  });
});

describe("qoralama", () => {
  it("to'liq jumla: hisob, kontragent topiladi", () => {
    const text = "Kassadan 500 ming so'm ta'minotchi Karimga to'ladim";
    const d = buildDraft({ text, options, todayIso: TODAY, ai: { counterpartyName: "Karim", categoryName: "Xom ashyo" } });
    expect(d.kind).toBe("OUT");
    expect(d.amount).toBe(500_000);
    expect(d.currency).toBe("UZS");
    expect(d.accountId).toBe("a-kassa");
    expect(d.counterpartyId).toBe("p-karim");
    expect(d.categoryId).toBe("c-xom");
    expect(draftText(d, TODAY)).toContain("500 000 so'm");
  });
  it("AI'siz ham matndan topadi (qoidali)", () => {
    const d = buildDraft({ text: "chiqim 200000 transport", options, todayIso: TODAY });
    expect(d.kind).toBe("OUT");
    expect(d.amount).toBe(200_000);
    expect(d.categoryId).toBe("c-trans");
  });
  it("topilmasa taxmin qilmaydi: ikkita kassa bo'lsa hisob tanlanmagan", () => {
    const two: Options = { ...options, accounts: [...options.accounts, { id: "a-k2", name: "Ikkinchi kassa", type: "CASH", currency: "UZS", isActive: true }] };
    const d = buildDraft({ text: "Kassadan 100 ming to'ladim", options: two, todayIso: TODAY });
    expect(d.accountId).toBeNull();
    expect(d.lists.a.length).toBeGreaterThan(1);
    expect(d.notes).toContain("hisob");
    expect(draftText(d, TODAY)).toContain("tanlanmagan");
  });
  it("arxivdagi hisob tanlanmaydi, USD faqat dollar hisobiga", () => {
    const d = buildDraft({ text: "150 dollar xarajat qildim", options, todayIso: TODAY });
    expect(d.currency).toBe("USD");
    expect(d.accountId).toBe("a-usd");
    expect(d.lists.a.every((c) => c.id !== "a-old")).toBe(true);
  });
  it("noaniq kontragent nomzodlar bilan so'raladi", () => {
    const d = buildDraft({ text: "Sardordan 1 million kirim bo'ldi", options, todayIso: TODAY, ai: { counterpartyName: "Sardor" } });
    expect(d.counterpartyId).toBeNull();
    expect(d.lists.p.length).toBe(2);
  });
  it("ro'yxatda yo'q kontragent ochiq matn sifatida ko'rsatiladi", () => {
    const d = buildDraft({ text: "Boburga 100 ming to'ladim", options, todayIso: TODAY, ai: { counterpartyName: "Bobur" } });
    expect(d.counterpartyId).toBeNull();
    expect(d.counterpartyName).toBe("Bobur");
    expect(draftText(d, TODAY)).toContain("ro'yxatda yo'q");
  });
  it("tizimiy kategoriya tanlanmaydi va summa 0 bo'lsa amount=0", () => {
    const d = buildDraft({ text: "komissiya haqida gap", options, todayIso: TODAY });
    expect(d.amount).toBe(0);
    expect(d.categoryId).toBeNull();
  });
  it("yo'nalish noma'lum bo'lsa kirim/chiqim tugmalari chiqadi", () => {
    const d = buildDraft({ text: "500 ming so'm", options, todayIso: TODAY });
    expect(d.kind).toBeNull();
    const kb = draftKeyboard("abc", d);
    expect(kb.inline_keyboard[0].map((b) => b.callback_data)).toEqual(["fd:abc:k:i", "fd:abc:k:o"]);
    // callback ma'lumoti 64 baytdan oshmaydi (cuid ~25 belgi)
    const id = "c".repeat(25);
    for (const row of draftKeyboard(id, d).inline_keyboard) for (const b of row) expect(b.callback_data.length).toBeLessThanOrEqual(64);
  });
  it("looksFinancial: faqat summa va yo'nalish birga bo'lsa", () => {
    expect(looksFinancial("chiqim 200000 transport")).toBe(true);
    expect(looksFinancial("Yetkazdim")).toBe(false);
    expect(looksFinancial("500 ming")).toBe(false);
  });
});

// ── Tasdiqlash oqimi ────────────────────────────────────────────

function baseDraft(over: Partial<Draft> = {}): Draft {
  return {
    kind: "OUT",
    amount: 500_000,
    currency: "UZS",
    currencyStated: true,
    accountId: "a-kassa",
    accountLabel: "Asosiy kassa (UZS)",
    categoryId: "c-xom",
    subcategoryId: null,
    categoryLabel: "Xom ashyo",
    counterpartyId: "p-karim",
    counterpartyName: "Karim Ota",
    departmentName: null,
    description: "Karimga to'lov",
    date: null,
    lists: { a: [], c: [], p: [] },
    notes: [],
    ...over,
  };
}

function makeDeps(init: { draft?: Draft; status?: string; userId?: string; expired?: boolean; canWrite?: boolean; createError?: Error } = {}) {
  const store = {
    row: {
      id: "d1",
      userId: init.userId ?? "u1",
      status: init.status ?? "PENDING",
      expiresAt: new Date(Date.now() + (init.expired ? -1000 : 600_000)),
      payload: init.draft ?? baseDraft(),
    } as DraftRow,
    paymentIds: undefined as string[] | undefined,
  };
  const create = vi.fn(async () => {
    if (init.createError) throw init.createError;
    await new Promise((r) => setTimeout(r, 5));
    return [{ id: "pay1", seq: 123, accountId: "a-kassa", currency: "UZS", amount: 500_000, type: "CASH_OUT", status: "CONFIRMED", orderId: null }];
  });
  const log = vi.fn(async () => {});
  const after = vi.fn();
  const deps: ConfirmDeps = {
    getDraft: async () => store.row,
    // atomik "claim": bitta chaqiruvgina PENDING'dan CONFIRMING'ga o'tkaza oladi
    claim: async () => {
      if (store.row.status !== "PENDING") return false;
      store.row.status = "CONFIRMING";
      return true;
    },
    finish: async (_id, status, ids) => {
      store.row.status = status;
      if (ids) store.paymentIds = ids;
    },
    canWrite: async () => init.canWrite ?? true,
    accountCurrency: async () => "UZS",
    create,
    balanceOf: async () => 4_500_000,
    log,
    after,
    now: () => new Date(),
  };
  return { deps, store, create, log, after };
}

describe("tasdiqlash oqimi", () => {
  it("tasdiqlash bosilgandagina yaratadi: balans va audit bilan", async () => {
    const { deps, store, create, log, after } = makeDeps();
    expect(create).not.toHaveBeenCalled();
    const res = await confirmDraft(deps, "d1", "u1");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.text).toContain("TR-123");
      expect(res.text).toContain("4 500 000 so'm");
    }
    expect(create).toHaveBeenCalledTimes(1);
    expect(store.row.status).toBe("DONE");
    expect(store.paymentIds).toEqual(["pay1"]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    const body = (create.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(body).toMatchObject({ kind: "OUT", accountId: "a-kassa", amount: 500_000, categoryId: "c-xom", counterpartyId: "p-karim" });
  });

  it("takroriy bosish: ikkinchi marta yaratmaydi", async () => {
    const { deps, create } = makeDeps();
    await confirmDraft(deps, "d1", "u1");
    const again = await confirmDraft(deps, "d1", "u1");
    expect(again).toMatchObject({ ok: false, code: "DONE" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("bir vaqtda ikki marta bosish: bittasi yoziladi", async () => {
    const { deps, create } = makeDeps();
    const [a, b] = await Promise.all([confirmDraft(deps, "d1", "u1"), confirmDraft(deps, "d1", "u1")]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("mablag' yetmasa: xato xabari, qoralama qayta tasdiqlash uchun ochiq", async () => {
    const { deps, store, create } = makeDeps({ createError: new ApiError("Asosiy kassada yetarli mablag' yo'q - mavjud: 100 UZS", 422, "INSUFFICIENT_FUNDS") });
    const res = await confirmDraft(deps, "d1", "u1");
    expect(res).toMatchObject({ ok: false, code: "FAILED" });
    if (!res.ok) expect(res.message).toContain("yetarli mablag'");
    expect(store.row.status).toBe("PENDING");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("to'liq emas qoralama yozilmaydi: hisob yo'q, yo'nalish yo'q, valyuta mos emas", async () => {
    for (const over of [{ accountId: null }, { kind: null }, { currency: "USD" as const }, { amount: 0 }]) {
      const { deps, create } = makeDeps({ draft: baseDraft(over) });
      const res = await confirmDraft(deps, "d1", "u1");
      expect(res).toMatchObject({ ok: false, code: "INCOMPLETE" });
      expect(create).not.toHaveBeenCalled();
    }
  });

  it("boshqa odam, muddati o'tgan, ruxsatsiz, bekor qilingan", async () => {
    let m = makeDeps({ userId: "u2" });
    expect(await confirmDraft(m.deps, "d1", "u1")).toMatchObject({ code: "FORBIDDEN" });
    m = makeDeps({ expired: true });
    expect(await confirmDraft(m.deps, "d1", "u1")).toMatchObject({ code: "EXPIRED" });
    m = makeDeps({ canWrite: false });
    expect(await confirmDraft(m.deps, "d1", "u1")).toMatchObject({ code: "NO_PERMISSION" });
    m = makeDeps({ status: "CANCELLED" });
    expect(await confirmDraft(m.deps, "d1", "u1")).toMatchObject({ ok: false });
    for (const x of [m]) expect(x.create).not.toHaveBeenCalled();
  });
});
