// OS-068: Telegram orqali ovozli kiritish (rahbar akkaunti ham) nima uchun ishlamayotganini aniqlash.
// Sof mantiq: kirish - muhit va foydalanuvchi holati, chiqish - tushunarli muammolar ro'yxati.

export interface StatusInput {
  botConfigured: boolean;
  webhookSecretSet: boolean;
  /** Ovoz xizmati kalitlari BORLIGI (qiymati hech qachon qaytarilmaydi) */
  openrouter: boolean;
  gemini: boolean;
  user: {
    isActive: boolean;
    /** akkaunt hozir bloklangan (lockedUntil kelajakda) */
    locked: boolean;
    telegramChatId: string | null;
    canWriteFinance: boolean;
  };
}

export interface Problem {
  code: "BOT_TOKEN" | "WEBHOOK_SECRET" | "VOICE_KEY" | "INACTIVE" | "LOCKED" | "NOT_LINKED" | "NO_PERMISSION";
  /** nima bo'lgan */
  text: string;
  /** nima qilish kerak */
  fix: string;
}

export interface TelegramStatus {
  telegramLinked: boolean;
  /** ovozli kiritish shu akkaunt uchun hozir ishlaydi */
  voiceReady: boolean;
  problems: Problem[];
}

export function diagnose(i: StatusInput): TelegramStatus {
  const problems: Problem[] = [];
  if (!i.botConfigured) problems.push({ code: "BOT_TOKEN", text: "Telegram bot kaliti serverda yo'q.", fix: "Serverga TELEGRAM_BOT_TOKEN qo'shing (tizim administratori)." });
  // Production'da secretsiz webhook 401 beradi: bot umuman javob bermaydi
  if (!i.webhookSecretSet) problems.push({ code: "WEBHOOK_SECRET", text: "Webhook maxfiy kaliti yo'q, production'da bot javob bermaydi.", fix: "Serverga TELEGRAM_WEBHOOK_SECRET qo'shing, so'ng Sozlamalar > Telegram > Webhook o'rnatish." });
  if (!i.openrouter && !i.gemini) problems.push({ code: "VOICE_KEY", text: "Ovozni matnga o'giruvchi xizmat kaliti yo'q.", fix: "Serverga OPENROUTER_API_KEY yoki GEMINI_API_KEY qo'shing." });
  if (!i.user.isActive) problems.push({ code: "INACTIVE", text: "Akkaunt faol emas.", fix: "Foydalanuvchilar ro'yxatida akkauntni faollashtiring." });
  if (i.user.locked) problems.push({ code: "LOCKED", text: "Akkaunt vaqtincha bloklangan.", fix: "Sozlamalar > Xavfsizlik bo'limida blokni oching." });
  if (!i.user.telegramChatId) problems.push({ code: "NOT_LINKED", text: "Telegram bu akkauntga ulanmagan.", fix: "Profilda «Telegramni ulash» tugmasini bosing va botda /start bosing." });
  if (!i.user.canWriteFinance) problems.push({ code: "NO_PERMISSION", text: "Moliya yozuvlarini qo'shish ruxsati yo'q.", fix: "Rolga «finance.write» ruxsatini bering (rahbarda hamma ruxsat bor)." });
  return {
    telegramLinked: !!i.user.telegramChatId,
    voiceReady: problems.length === 0,
    problems,
  };
}
