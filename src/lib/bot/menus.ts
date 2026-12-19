// Rollar, ularning pastki menyusi va menyu matnini tanish.
import type { ReplyMarkup } from "@/lib/telegram";

export type BotRole = "CLIENT" | "SUPPLIER" | "DRIVER";
export type Intent =
  | "orders" | "debt" | "new_order" | "office"
  | "balance" | "payments"
  | "deliveries" | "delivered_hint" | "fees"
  | "accounts" | "today" | "help" | "menu";

const kb = (keyboard: ReplyMarkup["keyboard"], placeholder: string): ReplyMarkup => ({
  keyboard,
  resize_keyboard: true,
  is_persistent: true,
  input_field_placeholder: placeholder,
});

export const clientKeyboard = kb(
  [
    [{ text: "📦 Yangi buyurtma", style: "primary" }],
    [{ text: "🛒 Buyurtmalarim" }, { text: "💳 Qarzim qancha?" }],
    [{ text: "☎️ Menejer bilan bog'lanish" }],
  ],
  "Menyudan tanlang yoki yozing"
);
// "Hisob-kitobimiz" (mijoznikidan farqli): odatda ta'minotchi emas, BIZ unga qarzdormiz.
export const supplierKeyboard = kb(
  [[{ text: "📊 Hisob-kitobimiz" }, { text: "💰 To'lovlar tarixi" }], [{ text: "☎️ Rahbariyat" }]],
  "Menyudan tanlang"
);
// "Yetkazdim" bu yerda yo'q - u har bir buyurtma kartochkasi ostida turadi
export const driverKeyboard = kb(
  [[{ text: "📋 Yetkazishlarim", style: "primary" }], [{ text: "💰 Yo'l kira" }, { text: "☎️ Bosh ofis" }]],
  "Menyudan tanlang"
);
export const staffKeyboard = kb(
  [[{ text: "💼 Hisoblar" }, { text: "🧾 Bugungi yozuvlar" }], [{ text: "❓ Yordam" }]],
  "Masalan: kassadan 500 ming transportga"
);
export const contactRequestKeyboard: ReplyMarkup = {
  keyboard: [[{ text: "📱 Telefon raqamimni yuborish", request_contact: true, style: "primary" }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

export const keyboardOf = (role: BotRole): ReplyMarkup =>
  role === "CLIENT" ? clientKeyboard : role === "SUPPLIER" ? supplierKeyboard : driverKeyboard;

const key = (s: string) =>
  s.toLowerCase().replace(/[ʻʼ'’`‘´]/g, "").replace(/[^\p{L}\p{N}\s/]/gu, " ").replace(/\s+/g, " ").trim();

// Aniq mos kelishi shart: "Bugungi ko'cha 5" degan manzil menyu tugmasi deb qabul qilinmasin.
// Eski klaviaturalar telefonda saqlanib qoladi - ularning matnlari ham shu yerda.
const EXACT: Record<string, Intent> = {};
const add = (intent: Intent, ...labels: string[]) => labels.forEach((l) => (EXACT[key(l)] = intent));
add("orders", "🛒 Buyurtmalarim", "buyurtmalar");
add("debt", "💳 Qarzim qancha?", "qarzim", "qarz");
add("new_order", "📦 Yangi buyurtma", "buyurtma berish", "buyurtma bermoqchiman", "/buyurtma");
add("office", "☎️ Menejer bilan bog'lanish", "☎️ Bosh ofis", "☎️ Rahbariyat", "menejer", "telefon");
add("balance", "📊 Hisob-kitobimiz", "📊 Qarzim qancha?", "hisob kitob");
add("payments", "💰 To'lovlar tarixi", "to'lovlar");
add("deliveries", "📋 Yetkazishlarim", "📋 Bugungi yetkazishlar", "yetkazishlar");
add("delivered_hint", "✅ Yetkazdim");
add("fees", "💰 Yo'l kira", "yol kira", "yo'lkira");
add("accounts", "💼 Hisoblar", "balans", "qoldiq");
add("today", "🧾 Bugungi yozuvlar");
add("help", "❓ Yordam", "/yordam", "/help");
add("menu", "/start", "/menyu", "/menu", "menyu");

export function intentOf(text: string): Intent | null {
  // "/start@bot", "/start payload"
  const cmd = /^\/([a-z]+)(@\w+)?(\s|$)/i.exec(text.trim());
  if (cmd) return EXACT[`/${cmd[1].toLowerCase()}`] ?? "menu";
  return EXACT[key(text)] ?? null;
}
