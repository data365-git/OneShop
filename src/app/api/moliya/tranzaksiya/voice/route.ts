import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { optionsForParse } from "@/lib/finance-voice";
import { tashkentToday } from "@/lib/finance-core";
import { analyzeVoice, isVoiceConfigured } from "@/lib/voice-ai";
import { VoiceFailedError, VoiceNotConfiguredError, clarificationsFor, formFromDraft } from "@/lib/voice-core";

// Meeting: "ikkinchi etap ovoz" - rahbar tranzaksiyani forma to'ldirmasdan ovozli aytib kiritsin.
// Telegram bot bilan BIR XIL tahlil (voice-ai.analyzeVoice): kategoriya, kontragent, hisob, bo'lim, sana, izoh.
// Pul harakati bu yerda YARATILMAYDI: forma to'ldiriladi, foydalanuvchi ko'rib "Saqlash" bosadi (tasdiqlash qoladi).
// Kalit yo'q bo'lsa 503 emas, tushunarli xabar (422, code VOICE_NOT_CONFIGURED).

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    await requireApiPermission("finance.write");

    if (!isVoiceConfigured()) {
      return jsonErr(new VoiceNotConfiguredError().message, 422, "VOICE_NOT_CONFIGURED");
    }

    const form = await req.formData();
    const file = form.get("audio");
    if (!(file instanceof File)) return jsonErr("Audio fayl topilmadi", 400);
    if (file.size > MAX_BYTES) return jsonErr("Ovozli xabar juda uzun, qisqaroq ayting", 413);

    const buffer = Buffer.from(await file.arrayBuffer());
    const options = await optionsForParse();
    const result = await analyzeVoice(buffer, file.type || "audio/webm", options, tashkentToday());
    // Sekinlik qayerda ekanini loglardan ko'rish uchun (maqsad <= 5 soniya)
    console.log(
      `[voice] audio=${Math.round(buffer.length / 1024)}KB ${Object.entries(result.timings).map(([k, v]) => `${k}=${v}ms`).join(" ")} xizmat=${result.provider}`
    );

    const fields = formFromDraft(result.draft);
    return jsonOk({
      transcript: result.transcript,
      ...fields,
      // eski mijoz maydonlari (orqaga moslik)
      accountName: result.draft.accountLabel,
      // Web formada hisob allaqachon tanlangan turadi, shuning uchun "qaysi hisob?" deb to'smaymiz
      clarifications: clarificationsFor(result.draft).filter((c) => c.field !== "account"),
      ms: result.timings.total,
    });
  } catch (e) {
    if (e instanceof VoiceNotConfiguredError) return jsonErr(e.message, 422, "VOICE_NOT_CONFIGURED");
    if (e instanceof VoiceFailedError) return jsonErr(e.message, 502, "VOICE_FAILED");
    return handleError(e);
  }
}
