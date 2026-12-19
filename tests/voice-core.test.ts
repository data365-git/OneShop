import { describe, expect, it } from "vitest";
import { buildDraft, type Options } from "@/lib/finance-voice-core";
import {
  buildVoicePrompt,
  clarificationsFor,
  contextFromOptions,
  formFromDraft,
  parseVoiceJson,
  staggered,
  stopwatch,
} from "@/lib/voice-core";

const options: Options = {
  accounts: [
    { id: "a1", name: "Asosiy kassa", type: "CASH", currency: "UZS", isActive: true },
    { id: "a2", name: "Uzcard 9953", type: "BANK", currency: "UZS", isActive: true },
    { id: "a3", name: "Dollar kassa", type: "CASH", currency: "USD", isActive: true },
  ],
  categories: [
    { id: "c1", name: "Kommunal", type: "expense", archived: false, isSystem: false, subcategories: [{ id: "s1", name: "Wi-Fi", archived: false }] },
    { id: "c2", name: "Sotuv", type: "income", archived: false, isSystem: false, subcategories: [] },
  ],
  counterparties: [{ id: "p1", name: "Karim aka", type: "SUPPLIER" }],
  departments: [{ id: "d1", name: "Marketing", isActive: true }],
};

describe("parseVoiceJson", () => {
  it("toza JSON", () => {
    const r = parseVoiceJson('{"transcript":"wifi 120 ming","kind":"OUT","amount":120000,"currency":"UZS","categoryName":"Kommunal"}');
    expect(r?.transcript).toBe("wifi 120 ming");
    expect(r?.hints).toMatchObject({ kind: "OUT", amount: 120000, currency: "UZS", categoryName: "Kommunal", counterpartyName: null });
  });
  it("```json o'rami va ortiqcha matn", () => {
    const r = parseVoiceJson('Mana:\n```json\n{"transcript":"x","kind":"IN","amount":5}\n```');
    expect(r?.hints.kind).toBe("IN");
  });
  it("noto'g'ri qiymatlar null bo'ladi, taxmin qilinmaydi", () => {
    const r = parseVoiceJson('{"transcript":"x","kind":"XYZ","amount":"ko\'p","currency":"GBP"}');
    expect(r?.hints).toMatchObject({ kind: null, amount: null, currency: null });
  });
  it("JSON bo'lmasa null", () => {
    expect(parseVoiceJson("kechirasiz")).toBeNull();
    expect(parseVoiceJson("{buzuq")).toBeNull();
  });
});

describe("staggered (OS-092: ketma-ket kutish o'rniga)", () => {
  const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((res, rej) => {
      const t = setTimeout(res, ms);
      signal?.addEventListener("abort", () => {
        clearTimeout(t);
        rej(new Error("abort"));
      });
    });

  it("birinchisi tez bo'lsa ikkinchisi boshlanmaydi", async () => {
    let second = false;
    const r = await staggered<string>(
      [async () => "a", async () => ((second = true), "b")],
      { delayMs: 50, deadlineMs: 500 }
    );
    expect(r).toBe("a");
    await sleep(80);
    expect(second).toBe(false);
  });
  it("birinchisi sekin bo'lsa ikkinchisi parallel ishga tushadi va tezi yutadi", async () => {
    const t0 = Date.now();
    const r = await staggered<string>(
      [async (s) => (await sleep(400, s), "sekin"), async () => "zaxira"],
      { delayMs: 30, deadlineMs: 1000 }
    );
    expect(r).toBe("zaxira");
    expect(Date.now() - t0).toBeLessThan(300);
  });
  it("birinchisi xato bersa kutmasdan keyingisiga o'tadi", async () => {
    const t0 = Date.now();
    const r = await staggered<string>(
      [async () => Promise.reject(new Error("429")), async () => "ok"],
      { delayMs: 500, deadlineMs: 1000 }
    );
    expect(r).toBe("ok");
    expect(Date.now() - t0).toBeLessThan(200);
  });
  it("hammasi yiqilsa oxirgi xato bilan rad etadi", async () => {
    await expect(
      staggered<string>([async () => Promise.reject(new Error("e1")), async () => Promise.reject(new Error("e2"))], { delayMs: 10, deadlineMs: 500 })
    ).rejects.toThrow("e2");
  });
  it("umumiy chegara: osilib qolgan xizmat deadline'dan keyin rad etiladi", async () => {
    const t0 = Date.now();
    await expect(staggered<string>([(s) => sleep(2000, s).then(() => "x")], { delayMs: 10, deadlineMs: 80 })).rejects.toBeTruthy();
    expect(Date.now() - t0).toBeLessThan(400);
  });
  it("g'olibdan keyin qolganlari bekor qilinadi (signal)", async () => {
    let aborted = false;
    await staggered<string>(
      [async () => "tez", async () => "x"],
      { delayMs: 0, deadlineMs: 500 }
    );
    await staggered<string>(
      [async (s) => (s.addEventListener("abort", () => (aborted = true)), await sleep(300, s).catch(() => undefined), "sekin"), async () => "tez"],
      { delayMs: 10, deadlineMs: 500 }
    );
    await sleep(20);
    expect(aborted).toBe(true);
  });
});

describe("umumiy qoralama: web va Telegram bir xil natija (OS-067)", () => {
  const today = "2026-12-19";
  it("Wi-Fi ga 120 000 so'm to'ladim: summa, yo'nalish, kategoriya, hisob", () => {
    const hints = parseVoiceJson('{"transcript":"Bugun kassadan Wi-Fi ga 120 000 so\'m to\'ladim","kind":"OUT","amount":120000,"currency":"UZS","categoryName":"Kommunal","subcategoryName":"Wi-Fi","description":"Wi-Fi to\'lovi"}')!;
    const d = buildDraft({ text: hints.transcript, options, ai: hints.hints, todayIso: today });
    expect(d).toMatchObject({ kind: "OUT", amount: 120000, currency: "UZS", currencyStated: true, categoryId: "c1", subcategoryId: "s1", accountId: "a1" });
    expect(clarificationsFor(d)).toEqual([]);
    const f = formFromDraft(d);
    expect(f).toMatchObject({ kind: "OUT", amount: 120000, categoryId: "c1", subcategoryId: "s1", accountId: "a1" });
  });
  it("hisob aytilmasa taxmin qilinmaydi: so'raladi (bir valyutada kassa ham, karta ham bor)", () => {
    const d = buildDraft({ text: "Wi-Fi ga 120 000 so'm to'ladim", options, ai: null, todayIso: today });
    expect(d.accountId).toBeNull();
    expect(clarificationsFor(d).some((x) => x.field === "account")).toBe(true);
  });
  it("kontragent, bo'lim va kecha sanasi aniqlanadi", () => {
    const hints = parseVoiceJson('{"transcript":"kecha Karim akaga 300 ming berdim","counterpartyName":"Karim aka","departmentName":"Marketing","date":"2026-12-18"}')!;
    const d = buildDraft({ text: hints.transcript, options, ai: hints.hints, todayIso: today });
    expect(d).toMatchObject({ counterpartyId: "p1", departmentName: "Marketing", date: "2026-12-18", kind: "OUT", amount: 300000 });
  });
  it("model xato qaytarsa ham qoidaviy tahlil summani topadi (AI yo'q)", () => {
    const d = buildDraft({ text: "kassadan 500 ming so'm transportga to'ladim", options, ai: null, todayIso: today });
    expect(d).toMatchObject({ kind: "OUT", amount: 500000, accountId: "a1" });
  });
  it("summa tushunilmasa: bloklovchi so'rov", () => {
    const d = buildDraft({ text: "Wi-Fi uchun to'ladim", options, ai: null, todayIso: today });
    const c = clarificationsFor(d);
    expect(c.find((x) => x.field === "amount")?.blocking).toBe(true);
  });
  it("valyuta aytilmasa: bloklamaydigan so'rov (so'm deb olindi)", () => {
    const d = buildDraft({ text: "chiqim 120000 transport", options, ai: null, todayIso: today });
    const c = clarificationsFor(d).find((x) => x.field === "currency");
    expect(c).toBeTruthy();
    expect(c?.blocking).toBe(false);
  });
  it("yo'nalish aniqlanmasa so'raladi", () => {
    const d = buildDraft({ text: "500 ming so'm", options, ai: null, todayIso: today });
    expect(clarificationsFor(d).some((x) => x.field === "kind" && x.blocking)).toBe(true);
  });
});

describe("kontekst va prompt", () => {
  it("faol bo'lmagan/arxiv ro'yxatlar promptga tushmaydi", () => {
    const o: Options = {
      ...options,
      accounts: [...options.accounts, { id: "a9", name: "Eski hisob", type: "CASH", currency: "UZS", isActive: false }],
      categories: [...options.categories, { id: "c9", name: "Arxivli", type: "expense", archived: true, isSystem: false, subcategories: [] }],
    };
    const p = buildVoicePrompt(contextFromOptions(o, "2026-12-19"));
    expect(p).toContain("Asosiy kassa (UZS)");
    expect(p).not.toContain("Eski hisob");
    expect(p).not.toContain("Arxivli");
    expect(p).toContain("2026-12-19");
  });
  it("kontragentlar 200 tadan oshmaydi", () => {
    const many: Options = { ...options, counterparties: Array.from({ length: 500 }, (_, i) => ({ id: String(i), name: `K${i}`, type: "CLIENT" })) };
    expect(contextFromOptions(many, "2026-12-19").counterparties).toHaveLength(200);
  });
});

describe("stopwatch", () => {
  it("bosqich vaqtlarini va jamini hisoblaydi", () => {
    let t = 1000;
    const sw = stopwatch(() => t);
    t += 120;
    sw.mark("stt");
    t += 30;
    sw.mark("qoralama");
    expect(sw.marks()).toEqual({ stt: 120, qoralama: 30, total: 150 });
    expect(sw.line("voice")).toBe("[voice] stt=120ms qoralama=30ms jami=150ms");
  });
});
