import { afterEach, describe, expect, it, vi } from "vitest";
import type { Options } from "@/lib/finance-voice-core";
import { analyzeVoice, isVoiceConfigured, transcribeAndParse } from "@/lib/voice-ai";
import { VoiceFailedError, VoiceNotConfiguredError } from "@/lib/voice-core";

// Haqiqiy tashqi so'rov YUBORILMAYDI: fetch har doim soxta, global fetch esa tashlaydi.
const realFetch = vi.fn(() => {
  throw new Error("HAQIQIY TARMOQ CHAQIRILDI");
});
vi.stubGlobal("fetch", realFetch);
afterEach(() => realFetch.mockClear());

const ctx = { todayIso: "2026-12-19", accounts: ["Asosiy kassa (UZS)"], categories: [], counterparties: [], departments: [] };
const audio = Buffer.from("fake-audio");
const KEY = "sk-test-NEVER-REAL";

const orOk = (json: object) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(json) } }] }) }) as Response;
const orFail = (status = 500) => ({ ok: false, status, json: async () => ({ error: { message: "xato" } }) }) as Response;
const geminiOk = (json: object) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(json) }] } }] }) }) as Response;

const options: Options = {
  accounts: [{ id: "a1", name: "Asosiy kassa", type: "CASH", currency: "UZS", isActive: true }],
  categories: [{ id: "c1", name: "Kommunal", type: "expense", archived: false, isSystem: false, subcategories: [{ id: "s1", name: "Wi-Fi", archived: false }] }],
  counterparties: [],
  departments: [],
};

describe("kalit yo'q (OS-067)", () => {
  it("isVoiceConfigured false", () => {
    expect(isVoiceConfigured({ env: { openRouterKey: "", geminiKey: "" } })).toBe(false);
    expect(isVoiceConfigured({ env: { openRouterKey: KEY } })).toBe(true);
  });
  it("503 emas: tushunarli VoiceNotConfiguredError, tarmoqqa chiqmaydi", async () => {
    const f = vi.fn();
    await expect(transcribeAndParse(audio, "audio/wav", ctx, { fetch: f as never, env: { openRouterKey: "", geminiKey: "" } })).rejects.toBeInstanceOf(VoiceNotConfiguredError);
    expect(f).not.toHaveBeenCalled();
    expect(realFetch).not.toHaveBeenCalled();
  });
  it("xabarda 'qo'lda kiriting' yo'l-yo'rig'i bor", () => {
    expect(new VoiceNotConfiguredError().message).toMatch(/qo'lda/);
  });
});

describe("transcribeAndParse: OpenRouter + zaxira + Gemini", () => {
  it("OpenRouter: BITTA chaqiruv, Authorization kalit bilan, audio base64, JSON olinadi", async () => {
    const f = vi.fn(async () => orOk({ transcript: "wifi 120 ming", kind: "OUT", amount: 120000 }));
    const r = await transcribeAndParse(audio, "audio/ogg", ctx, { fetch: f as never, env: { openRouterKey: KEY, geminiKey: "" } });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("openrouter.ai");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body.messages[0].content[1].input_audio.data).toBe(audio.toString("base64"));
    expect(body.messages[0].content[0].text).toContain("Asosiy kassa (UZS)");
    expect(r.transcript).toBe("wifi 120 ming");
    expect(r.hints).toMatchObject({ kind: "OUT", amount: 120000 });
    expect(r.provider).toMatch(/^openrouter:/);
  });
  it("asosiy model 500 bersa zaxira modelga darhol o'tadi", async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      const model = JSON.parse(init.body as string).model as string;
      return model.includes("flash-lite") ? orOk({ transcript: "zaxira" }) : orFail(500);
    });
    const r = await transcribeAndParse(audio, "audio/ogg", ctx, { fetch: f as never, env: { openRouterKey: KEY, geminiKey: "" }, hedgeMs: 5_000 });
    expect(r.transcript).toBe("zaxira");
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("hedge: asosiy sekin bo'lsa zaxira parallel boshlanadi", async () => {
    const f = vi.fn((_u: string, init: RequestInit) => {
      const model = JSON.parse(init.body as string).model as string;
      if (!model.includes("flash-lite")) return new Promise<Response>((_, rej) => init.signal?.addEventListener("abort", () => rej(new Error("abort"))));
      return Promise.resolve(orOk({ transcript: "tez zaxira" }));
    });
    const t0 = Date.now();
    const r = await transcribeAndParse(audio, "audio/ogg", ctx, { fetch: f as never, env: { openRouterKey: KEY, geminiKey: "" }, hedgeMs: 30 });
    expect(r.transcript).toBe("tez zaxira");
    expect(Date.now() - t0).toBeLessThan(500);
  });
  it("faqat Gemini kaliti: to'g'ridan-to'g'ri Gemini, kalit sarlavhada (URL'da emas)", async () => {
    const f = vi.fn(async () => geminiOk({ transcript: "salom", amount: 5 }));
    const r = await transcribeAndParse(audio, "audio/wav", ctx, { fetch: f as never, env: { openRouterKey: "", geminiKey: KEY } });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
    expect(r.provider).toMatch(/^gemini:/);
  });
  it("OpenRouter ikkala modeli yiqilsa Gemini'ga o'tadi", async () => {
    const f = vi.fn(async (u: string) => (u.includes("openrouter") ? orFail(503) : geminiOk({ transcript: "gemini javob" })));
    const r = await transcribeAndParse(audio, "audio/ogg", ctx, { fetch: f as never, env: { openRouterKey: KEY, geminiKey: KEY }, hedgeMs: 5 });
    expect(r.transcript).toBe("gemini javob");
  });
  it("hammasi yiqilsa: VoiceFailedError, xabarda kalit yo'q", async () => {
    const f = vi.fn(async () => orFail(500));
    const err = await transcribeAndParse(audio, "audio/ogg", ctx, { fetch: f as never, env: { openRouterKey: KEY, geminiKey: "" }, hedgeMs: 5 }).catch((e) => e);
    expect(err).toBeInstanceOf(VoiceFailedError);
    expect(String(err.message)).not.toContain(KEY);
  });
  it("model oddiy matn qaytarsa - transkript sifatida olinadi, maydonlar null", async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "kassadan 500 ming transport" } }] }) }) as Response);
    const r = await transcribeAndParse(audio, "audio/ogg", ctx, { fetch: f as never, env: { openRouterKey: KEY, geminiKey: "" } });
    expect(r.transcript).toBe("kassadan 500 ming transport");
    expect(r.hints).toBeNull();
  });
  it("qo'llab-quvvatlanmaydigan format (webm) OpenRouter'ga yuborilmaydi, Gemini ishlaydi", async () => {
    const f = vi.fn(async (u: string) => (u.includes("openrouter") ? orOk({ transcript: "x" }) : geminiOk({ transcript: "webm ok" })));
    const r = await transcribeAndParse(audio, "audio/webm", ctx, { fetch: f as never, env: { openRouterKey: KEY, geminiKey: KEY }, hedgeMs: 5 });
    expect(r.transcript).toBe("webm ok");
    expect(f.mock.calls.every(([u]) => !String(u).includes("openrouter"))).toBe(true);
  });
});

describe("analyzeVoice (web + Telegram umumiy)", () => {
  it("Wi-Fi ga 120 000 so'm to'ladim -> tayyor qoralama, vaqt o'lchovlari bilan", async () => {
    const f = vi.fn(async () =>
      orOk({ transcript: "Bugun Wi-Fi ga 120 000 so'm to'ladim", kind: "OUT", amount: 120000, currency: "UZS", categoryName: "Kommunal", subcategoryName: "Wi-Fi" })
    );
    const r = await analyzeVoice(audio, "audio/wav", options, "2026-12-19", { fetch: f as never, env: { openRouterKey: KEY, geminiKey: "" } });
    expect(f).toHaveBeenCalledTimes(1); // OS-092: ikkinchi LLM chaqiruvi yo'q
    expect(r.draft).toMatchObject({ kind: "OUT", amount: 120000, categoryId: "c1", subcategoryId: "s1", accountId: "a1" });
    expect(r.timings).toHaveProperty("total");
    expect(r.timings).toHaveProperty("stt+tushunish");
  });
  it("bo'sh transkript: VoiceFailedError", async () => {
    const f = vi.fn(async () => orOk({ transcript: "", kind: null }));
    await expect(analyzeVoice(audio, "audio/wav", options, "2026-12-19", { fetch: f as never, env: { openRouterKey: KEY, geminiKey: "" } })).rejects.toBeInstanceOf(VoiceFailedError);
  });
});
