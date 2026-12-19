// Telegram Bot webhook: faqat tekshiradi va lib/bot/dispatch.ts ga uzatadi.
// Sozlash: TELEGRAM_BOT_TOKEN va TELEGRAM_WEBHOOK_SECRET; webhook - Sozlamalar → Telegram.
import { NextResponse } from "next/server";
import { processUpdate, type Update } from "@/lib/bot/dispatch";
import { isTelegramConfigured } from "@/lib/telegram";
import { sameHash } from "@/lib/two-factor";

// Telegram javobni uzoq kutsa update'ni qayta yuboradi va shu chatning navbatini to'xtatadi.
// Ish 8 soniyadan oshsa 200 qaytaramiz, o'zi esa fonda oxirigacha ishlaydi.
const ANSWER_WITHIN_MS = 8000;

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const given = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (secret ? !sameHash(given, secret) : process.env.NODE_ENV === "production") {
    if (!secret) console.error("[bot] TELEGRAM_WEBHOOK_SECRET yo'q - webhook yopiq");
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const update = (await req.json().catch(() => null)) as Update | null;
  if (!update) return NextResponse.json({ ok: true });

  let timer: NodeJS.Timeout | undefined;
  await Promise.race([processUpdate(update), new Promise<void>((r) => (timer = setTimeout(r, ANSWER_WITHIN_MS)))]);
  clearTimeout(timer);
  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ configured: isTelegramConfigured(), webhook: "/api/telegram/webhook" });
}
