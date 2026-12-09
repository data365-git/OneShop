// Gemini (Google AI Studio) - ovozli xabarni matnga o'girish.
// Meeting: "ovozli xabar tashlasalar ham o'zi kiritib qo'yadi robotni o'zi."

import { isOpenRouterConfigured, transcribeViaOpenRouter } from "@/lib/stt-openrouter";
import type { AiHints, Cur, Kind } from "@/lib/finance-voice-core";

const API_KEY = process.env.GEMINI_API_KEY ?? "";
// "gemini-flash-latest" alias ANIQ VERSIYAGA PIN QILINMAGAN - production'da
// sinovdan o'tkazilganda bu hozir "gemini-3.8-flash"ga ishora qilib chiqdi,
// audio uchun "thinking" bosqichi bilan 50-90s+ javob berayotgan (ba'zan
// 90s'dan ham oshib ketadi). Aniq "gemini-3.6-flash" versiyasi xuddi shu
// audio uchun izchil ~3-4s javob berdi (uch marta sinovdan o'tkazildi).
// Shuning uchun aniq versiyaga pin qilamiz - Google keyinchalik buni ham
// o'chirsa, xato aniq "model topilmadi" bo'lib chiqadi (sekin osilib
// qolish emas), shunda MODEL'ni yangilash kerak bo'ladi.
const MODEL = "gemini-3.6-flash";

export function isGeminiConfigured() {
  return !!API_KEY;
}

/** Ovozni matnga o'girish uchun kamida bitta xizmat (OpenRouter yoki Gemini) sozlangan. */
export function isSttConfigured() {
  return isOpenRouterConfigured() || !!API_KEY;
}

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
}

// "parts[0]" deb ishonib bo'lmaydi - model "thinking"ni yoqib qo'yganda
// (yoki Google standart qiymatini o'zgartirganda, bir marta "-latest"
// alias'ida shunday bo'lgan edi) fikrlash qismi alohida part sifatida
// kelishi mumkin, asosiy javob keyingi part'da bo'ladi. Shu sababli barcha
// part'larni ko'rib, "thought" deb belgilanmagan birinchi matnni olamiz.
function extractText(data: GeminiResponse): string | undefined {
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const answer = parts.find((p) => p.text && !p.thought);
  return answer?.text ?? parts.find((p) => p.text)?.text;
}

function describeEmptyResponse(data: GeminiResponse): string {
  const finishReason = data?.candidates?.[0]?.finishReason;
  const blockReason = data?.promptFeedback?.blockReason;
  const detail = blockReason
    ? `bloklandi: ${blockReason}`
    : finishReason && finishReason !== "STOP"
      ? `finishReason: ${finishReason}`
      : "sabab noma'lum";
  return `Gemini matn qaytarmadi (${detail})`;
}

async function callGemini(body: Record<string, unknown>, timeoutMs = 25_000): Promise<GeminiResponse> {
  if (!API_KEY) throw new Error("GEMINI_API_KEY sozlanmagan");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;
  const attempts = 2;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new Error(
        e instanceof Error && e.name === "TimeoutError"
          ? "Gemini javob bermadi (timeout) - birozdan keyin qayta urinib ko'ring"
          : `Gemini bilan bog'lanishda xato: ${e instanceof Error ? e.message : String(e)}`
      );
    }
    const data = await res.json();
    if (!res.ok) {
      const message: string = data?.error?.message ?? res.statusText;
      const overloaded = /high demand|overloaded|503/i.test(message);
      if (overloaded && attempt < attempts) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw new Error(
        overloaded
          ? "Gemini hozir band - birozdan keyin qayta urinib ko'ring"
          : `Gemini xatosi: ${message}`
      );
    }
    return data;
  }
  throw new Error("Gemini bilan bog'lanib bo'lmadi");
}

/**
 * Audio (masalan Telegram ovozli xabar, OGG/Opus) ni Gemini orqali
 * o'zbek tilidagi matnga o'giradi. Xato bo'lsa - throw qiladi, chaqiruvchi
 * tomon foydalanuvchiga tushunarli xabar ko'rsatishi kerak.
 */
export async function transcribeAudio(
  audio: Buffer,
  mimeType: string
): Promise<string> {
  // OpenRouter (Gemini Flash) birinchi, xato bo'lsa pastdagi to'g'ridan-to'g'ri Gemini
  if (isOpenRouterConfigured()) {
    try {
      return await transcribeViaOpenRouter(audio, mimeType);
    } catch (e) {
      console.warn("[stt] OpenRouter ishlamadi, Gemini'ga o'tamiz:", e instanceof Error ? e.message : e);
    }
  }
  const data = await callGemini({
    contents: [
      {
        parts: [
          {
            text:
              "Bu ovozli xabarni faqat o'zbek tilida yozma matnga o'gir. " +
              "Boshqa hech qanday izoh, sarlavha yoki tirnoq qo'ymasdan, " +
              "faqat aynan gapirilgan matnni qaytar.",
          },
          {
            inlineData: {
              mimeType,
              data: audio.toString("base64"),
            },
          },
        ],
      },
    ],
    // Transkripsiya oddiy vazifa - "thinking" kerak emas va ba'zan butun
    // token byudjetini fikrlashga sarflab, javob matnisiz qolib ketishiga
    // olib kelgan ("Gemini matn qaytarmadi" xatosi shundan kelib chiqqan).
    generationConfig: { thinkingConfig: { thinkingBudget: 0 } },
  });

  const text = extractText(data);
  if (!text) throw new Error(describeEmptyResponse(data));
  return text.trim();
}

export interface VoiceTransactionResult {
  transcript: string;
  kind: "IN" | "OUT";
  amount: number;
  currency: "UZS" | "USD" | "EUR" | "RUB";
  accountName: string | null;
  description: string;
}

/**
 * Meeting: "ikkinchi etap ovoz" - rahbar/xodim tranzaksiyani (kirim/chiqim)
 * qo'lda forma to'ldirmasdan, ovozli aytib kiritsin (masalan "kommunal
 * to'lov uchun kassadan 500 ming to'ladim"). BITTA Gemini chaqiruvida
 * audio to'g'ridan-to'g'ri JSON'ga o'giriladi (transkripsiya + tahlil
 * birga) - Google free-tier kvotasi juda tor (5 so'rov/daqiqa, ovozli
 * tranzaksiya bilan Telegram bot bitta kalitni bo'lishadi), shuning uchun
 * ikkita chaqiruv o'rniga bittasi kifoya qilinadi. Forma shu javob bilan
 * oldindan to'ldiriladi, lekin tranzaksiya YARATILMAYDI: rahbar ko'rib,
 * tasdiqlab "Saqlash" bosishi kerak.
 */
export async function parseVoiceTransaction(
  audio: Buffer,
  mimeType: string,
  accountNames: string[]
): Promise<VoiceTransactionResult> {
  const prompt =
    "Bu ovozli xabarda odam kassa/bank tranzaksiyasi (pul kirim yoki chiqimi) haqida gapiryapti. " +
    "Avval xabarni o'zbek tilida transkript qil, keyin shu asosda faqat quyidagi JSON formatda " +
    "javob ber, boshqa hech narsa yozmasdan:\n" +
    '{"transcript": "...", "kind": "IN" yoki "OUT", "amount": raqam (faqat son), ' +
    '"currency": "UZS" yoki "USD" yoki "EUR" yoki "RUB", ' +
    `"accountName": mavjud hisoblardan eng mos keladigani yoki null (mavjud hisoblar: ${accountNames.join(", ")}), ` +
    '"description": qisqa izoh (masalan "Kommunal to\'lov")}\n' +
    "\"kind\" - agar pul kirim bo'lsa (sotuv, to'lov qabul qilindi) \"IN\", agar chiqim bo'lsa (xarajat, to'lov qilindi) \"OUT\". " +
    "Agar summa aniq aytilmagan bo'lsa, amount: 0 qaytar.";

  const data = await callGemini({
    contents: [
      {
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: audio.toString("base64") } },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      thinkingConfig: { thinkingBudget: 0 },
    },
  });

  const raw = extractText(data);
  if (!raw) throw new Error(describeEmptyResponse(data));

  let parsed: Partial<VoiceTransactionResult>;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Gemini javobini o'qib bo'lmadi");
  }

  return {
    transcript: parsed.transcript ?? "",
    kind: parsed.kind === "OUT" ? "OUT" : "IN",
    amount: typeof parsed.amount === "number" ? parsed.amount : 0,
    currency:
      parsed.currency === "USD" || parsed.currency === "EUR" || parsed.currency === "RUB"
        ? parsed.currency
        : "UZS",
    accountName: parsed.accountName ?? null,
    description: parsed.description ?? "",
  };
}

export interface FinanceParseContext {
  todayIso: string;
  accounts: string[];
  categories: { name: string; type: "income" | "expense"; subs: string[] }[];
  counterparties: string[];
  departments: string[];
}

/**
 * Telegram bot: matndan (ovoz allaqachon matnga o'girilgan) kirim/chiqim maydonlarini
 * ajratadi. Natija faqat TAKLIF: nomlar keyin mavjud ro'yxatlar bilan tekshiriladi,
 * ro'yxatda yo'q narsa qabul qilinmaydi.
 */
export async function parseFinanceText(text: string, ctx: FinanceParseContext): Promise<AiHints> {
  const prompt =
    "Quyidagi xabarda odam kassa/bank tranzaksiyasi (pul kirimi yoki chiqimi) haqida gapiryapti (o'zbek yoki rus tilida). " +
    "Faqat JSON qaytar, boshqa hech narsa yozma:\n" +
    '{"kind":"IN"|"OUT"|null,"amount":son yoki null,"currency":"UZS"|"USD"|"EUR"|"RUB"|null,' +
    '"accountName":ro\'yxatdan aynan bitta nom yoki null,"categoryName":ro\'yxatdan nom yoki null,' +
    '"subcategoryName":ro\'yxatdan nom yoki null,"counterpartyName":kimga/kimdan (ism yoki kompaniya) yoki null,' +
    '"departmentName":ro\'yxatdan nom yoki null,"description":qisqa izoh yoki null,' +
    '"date":"YYYY-MM-DD" yoki null}\n' +
    "Qoidalar: pul chiqsa (to'ladim, berdim, xarajat) kind=OUT, kirsa (oldim, tushdi) kind=IN. " +
    "Summani raqamda yoz (500 ming = 500000). Ro'yxatda aniq mos nom bo'lmasa null qoldir, taxmin qilma. " +
    "'kecha' = bugundan bir kun oldin. Bugun: " + ctx.todayIso + ".\n" +
    "Hisoblar: " + ctx.accounts.join("; ") + "\n" +
    "Kategoriyalar: " + ctx.categories.map((c) => `${c.name} [${c.type === "income" ? "kirim" : "chiqim"}]` + (c.subs.length ? ` (${c.subs.join(", ")})` : "")).join("; ") + "\n" +
    "Kontragentlar: " + ctx.counterparties.join("; ") + "\n" +
    "Bo'limlar: " + ctx.departments.join("; ") + "\n" +
    "Xabar: " + JSON.stringify(text);

  const data = await callGemini({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0, thinkingConfig: { thinkingBudget: 0 } },
  }, 12_000);
  const raw = extractText(data);
  if (!raw) throw new Error(describeEmptyResponse(data));
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(raw);
  } catch {
    throw new Error("Gemini javobini o'qib bo'lmadi");
  }
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
  const cur = p.currency === "USD" || p.currency === "EUR" || p.currency === "RUB" || p.currency === "UZS" ? (p.currency as Cur) : null;
  return {
    kind: p.kind === "IN" || p.kind === "OUT" ? (p.kind as Kind) : null,
    amount: typeof p.amount === "number" && Number.isFinite(p.amount) ? p.amount : null,
    currency: cur,
    accountName: str(p.accountName),
    categoryName: str(p.categoryName),
    subcategoryName: str(p.subcategoryName),
    counterpartyName: str(p.counterpartyName),
    departmentName: str(p.departmentName),
    description: str(p.description),
    date: str(p.date),
  };
}
