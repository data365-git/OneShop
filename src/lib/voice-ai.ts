// Ovozli kirim-chiqim: server tomoni. Web (/api/moliya/tranzaksiya/voice) va Telegram bot BITTA shu funksiyadan
// foydalanadi (kategoriya, kontragent, hisob, sana, izoh bilan). Kalitlar faqat process.env'dan o'qiladi.
// Xizmat tartibi: OpenRouter (asosiy -> zaxira model) va to'g'ridan-to'g'ri Gemini "pog'onali" ishga tushadi
// (voice-core.staggered) - ketma-ket kutish yo'q.

import { audioFormatFromMime } from "@/lib/stt-openrouter";
import {
  VoiceFailedError,
  VoiceNotConfiguredError,
  buildVoicePrompt,
  contextFromOptions,
  parseVoiceJson,
  staggered,
  stopwatch,
  type VoiceContext,
} from "@/lib/voice-core";
import { buildDraft, type AiHints, type Draft, type Options } from "@/lib/finance-voice-core";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
// Model nomlari eskirsa kodni emas, muhit o'zgaruvchisini almashtirish kifoya.
const OR_PRIMARY = () => process.env.OPENROUTER_VOICE_MODEL || "google/gemini-3.6-flash";
const OR_BACKUP = () => process.env.OPENROUTER_VOICE_BACKUP_MODEL || "google/gemini-3.5-flash-lite";
const GEMINI_MODEL = () => process.env.GEMINI_VOICE_MODEL || "gemini-3.6-flash";

export interface VoiceEnv {
  openRouterKey?: string;
  geminiKey?: string;
}
export interface VoiceDeps {
  fetch?: typeof fetch;
  env?: VoiceEnv;
  /** keyingi xizmat qancha kutgandan keyin parallel boshlanadi */
  hedgeMs?: number;
  /** umumiy chegara */
  deadlineMs?: number;
}

const envOf = (d?: VoiceDeps): Required<VoiceEnv> => ({
  openRouterKey: d?.env?.openRouterKey ?? process.env.OPENROUTER_API_KEY ?? "",
  geminiKey: d?.env?.geminiKey ?? process.env.GEMINI_API_KEY ?? "",
});

/** Hech bo'lmasa bitta STT xizmati sozlangan. */
export function isVoiceConfigured(d?: VoiceDeps): boolean {
  const e = envOf(d);
  return !!(e.openRouterKey || e.geminiKey);
}

interface ProviderResult {
  raw: string;
  provider: string;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text?: unknown }).text ?? "") : "")).join("");
  return "";
}

async function viaOpenRouter(f: typeof fetch, key: string, model: string, audio: Buffer, mime: string, prompt: string, signal: AbortSignal, timeoutMs: number): Promise<ProviderResult> {
  const format = audioFormatFromMime(mime);
  if (!format) throw new Error(`OpenRouter: ${mime} formati qo'llab-quvvatlanmaydi`);
  const res = await f(OPENROUTER_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
    body: JSON.stringify({
      model,
      reasoning: { effort: "low" },
      messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "input_audio", input_audio: { data: audio.toString("base64"), format } }] }],
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: unknown } }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`OpenRouter ${model}: ${res.status} ${data.error?.message ?? ""}`.trim());
  const raw = textOf(data.choices?.[0]?.message?.content).trim();
  if (!raw) throw new Error(`OpenRouter ${model}: bo'sh javob`);
  return { raw, provider: `openrouter:${model}` };
}

async function viaGemini(f: typeof fetch, key: string, audio: Buffer, mime: string, prompt: string, signal: AbortSignal, timeoutMs: number): Promise<ProviderResult> {
  const model = GEMINI_MODEL();
  const res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: mime, data: audio.toString("base64") } }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0, thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(`Gemini ${model}: ${res.status} ${data.error?.message ?? ""}`.trim());
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const raw = (parts.find((p) => p.text && !p.thought) ?? parts.find((p) => p.text))?.text?.trim() ?? "";
  if (!raw) throw new Error(`Gemini ${model}: bo'sh javob`);
  return { raw, provider: `gemini:${model}` };
}

export interface VoiceParsed {
  transcript: string;
  /** null - model maydonlarni qaytarmadi (faqat transkript), qoidaviy tahlil ishlaydi */
  hints: AiHints | null;
  provider: string;
  ms: number;
}

/** Audio -> BITTA chaqiruv -> transkript + AI takliflari. Kalit yo'q: VoiceNotConfiguredError. */
export async function transcribeAndParse(audio: Buffer, mime: string, ctx: VoiceContext, deps?: VoiceDeps): Promise<VoiceParsed> {
  const env = envOf(deps);
  if (!env.openRouterKey && !env.geminiKey) throw new VoiceNotConfiguredError();
  const f = deps?.fetch ?? fetch;
  const prompt = buildVoicePrompt(ctx);
  const t0 = Date.now();

  const tasks: ((s: AbortSignal) => Promise<ProviderResult>)[] = [];
  if (env.openRouterKey) {
    tasks.push((s) => viaOpenRouter(f, env.openRouterKey, OR_PRIMARY(), audio, mime, prompt, s, 10_000));
    tasks.push((s) => viaOpenRouter(f, env.openRouterKey, OR_BACKUP(), audio, mime, prompt, s, 9_000));
  }
  if (env.geminiKey) tasks.push((s) => viaGemini(f, env.geminiKey, audio, mime, prompt, s, 10_000));

  let result: ProviderResult;
  try {
    result = await staggered(tasks, { delayMs: deps?.hedgeMs ?? 4_000, deadlineMs: deps?.deadlineMs ?? 14_000 });
  } catch (e) {
    console.error("[voice] hamma xizmat yiqildi:", e instanceof Error ? e.message : e);
    throw new VoiceFailedError("Ovozni hozir qayta ishlab bo'lmadi. Birozdan keyin urinib ko'ring yoki matn/qo'lda kiriting.");
  }
  const parsed = parseVoiceJson(result.raw);
  // Model JSON o'rniga oddiy matn qaytargan bo'lsa - shuni transkript deb olamiz, maydonlarni qoidalar topadi
  const transcript = parsed?.transcript || (parsed ? "" : result.raw.replace(/[{}"]/g, " ").trim());
  return { transcript, hints: parsed?.hints ?? null, provider: result.provider, ms: Date.now() - t0 };
}

export interface VoiceAnalysis {
  transcript: string;
  draft: Draft;
  provider: string;
  timings: Record<string, number>;
}

/**
 * UMUMIY tahlil: web ham, Telegram ham shu funksiyani chaqiradi.
 * options - yuklangan ro'yxatlar (loadFinanceOptions). Natija: qoralama (kategoriya, kontragent, hisob, sana, izoh).
 */
export async function analyzeVoice(
  audio: Buffer,
  mime: string,
  options: Options,
  todayIso: string,
  deps?: VoiceDeps
): Promise<VoiceAnalysis> {
  const sw = stopwatch();
  const parsed = await transcribeAndParse(audio, mime, contextFromOptions(options, todayIso), deps);
  sw.mark("stt+tushunish");
  if (!parsed.transcript) throw new VoiceFailedError("Ovozni tushunolmadim. Yaqinroqdan qayta ayting.");
  const draft = buildDraft({ text: parsed.transcript, options, ai: parsed.hints, todayIso });
  sw.mark("qoralama");
  return { transcript: parsed.transcript, draft, provider: parsed.provider, timings: sw.marks() };
}
