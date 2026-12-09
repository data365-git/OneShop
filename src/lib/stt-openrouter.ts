// OpenRouter orqali ovozni matnga o'girish (Gemini Flash, chat completions).
// Kalit faqat process.env.OPENROUTER_API_KEY'dan o'qiladi, hech qayerga yozilmaydi.
// Kalit faqat quyidagi ikki modelga ruxsat beruvchi guardrail'ga bog'langan.

const URL = "https://openrouter.ai/api/v1/chat/completions";
const PRIMARY_MODEL = "google/gemini-3.6-flash";
const BACKUP_MODEL = "google/gemini-3.5-flash-lite";

export function isOpenRouterConfigured() {
  return !!process.env.OPENROUTER_API_KEY;
}

/** Telegram ovozi (ogg/opus) to'g'ridan-to'g'ri qabul qilinadi, konvertatsiya shart emas. */
export function audioFormatFromMime(mime: string): string | null {
  const m = mime.toLowerCase();
  if (m.includes("ogg") || m.includes("opus")) return "ogg";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("wav")) return "wav";
  if (m.includes("m4a") || m.includes("mp4") || m.includes("aac")) return "m4a";
  if (m.includes("flac")) return "flac";
  return null;
}

interface OpenRouterResponse {
  choices?: { message?: { content?: unknown } }[];
  error?: { message?: string };
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text?: unknown }).text ?? "") : ""))
      .join("")
      .trim();
  }
  return "";
}

async function callModel(model: string, base64: string, format: string, timeoutMs: number): Promise<string> {
  const res = await fetch(URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model,
      // "none" ishlamaydi (majburiy fikrlash), "low" - minimal
      reasoning: { effort: "low" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Transcribe this Uzbek audio exactly. Output only the text." },
            { type: "input_audio", input_audio: { data: base64, format } },
          ],
        },
      ],
    }),
  });
  const data = (await res.json().catch(() => ({}))) as OpenRouterResponse;
  if (!res.ok) throw new Error(`OpenRouter ${model}: ${res.status} ${data.error?.message ?? ""}`.trim());
  const text = contentToText(data.choices?.[0]?.message?.content).trim();
  if (!text) throw new Error(`OpenRouter ${model}: bo'sh javob`);
  return text;
}

/** Asosiy model, xato bo'lsa zaxira model. Ikkalasi ham yiqilsa - throw (chaqiruvchi Gemini'ga o'tadi). */
export async function transcribeViaOpenRouter(audio: Buffer, mime: string): Promise<string> {
  const format = audioFormatFromMime(mime);
  if (!format) throw new Error(`OpenRouter: ${mime} formati qo'llab-quvvatlanmaydi`);
  const base64 = audio.toString("base64");
  try {
    return await callModel(PRIMARY_MODEL, base64, format, 20_000);
  } catch (e) {
    console.warn("[stt] asosiy model xatosi, zaxira modelga o'tamiz:", e instanceof Error ? e.message : e);
    return await callModel(BACKUP_MODEL, base64, format, 15_000);
  }
}
