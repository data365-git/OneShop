// Telegram webhook o'rnatish endpoint.
// Foydalanish: POST /api/telegram/setup — o'z domainga webhook o'rnatadi

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { officePhone, phoneKey } from "@/lib/bot/identity";
import { setCommands, setWebhook, getWebhookInfo, isTelegramConfigured } from "@/lib/telegram";
import { requireApiPermission, handleError, jsonOk, jsonErr } from "@/lib/api";

export async function GET() {
  try {
    await requireApiPermission("settings.write");
    if (!isTelegramConfigured())
      return jsonErr("TELEGRAM_BOT_TOKEN o'rnatilmagan", 400, "NOT_CONFIGURED");
    const [info, phone] = await Promise.all([getWebhookInfo(), officePhone()]);
    return jsonOk({ configured: true, webhook: info, officePhone: phone });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    await requireApiPermission("settings.write");
    if (!isTelegramConfigured())
      return jsonErr("TELEGRAM_BOT_TOKEN o'rnatilmagan", 400, "NOT_CONFIGURED");

    // Auto-derive URL from request headers (Railway sets host header correctly,
    // req.url uses internal port which Telegram rejects).
    const host = req.headers.get("host") ?? new URL(req.url).host;
    const proto = req.headers.get("x-forwarded-proto") ?? "https";
    const webhookUrl = `${proto}://${host}/api/telegram/webhook`;

    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!secret && process.env.NODE_ENV === "production")
      return jsonErr("TELEGRAM_WEBHOOK_SECRET o'rnatilmagan - usiz bot xabarlarni qabul qilmaydi", 400, "NO_SECRET");
    const result = await setWebhook(webhookUrl, secret);
    await setCommands();
    const info = await getWebhookInfo();
    return jsonOk({ result, info, webhookUrl });
  } catch (e) {
    return handleError(e);
  }
}

const PhoneBody = z.object({ officePhone: z.string().trim().max(40) });

/** Bosh ofis telefoni: botda «Menejer bilan bog'lanish» va chekda ko'rinadi */
export async function PATCH(req: Request) {
  try {
    const session = await requireApiPermission("settings.write");
    const { officePhone: phone } = PhoneBody.parse(await req.json());
    if (phone && !phoneKey(phone)) return jsonErr("Telefon raqamini to'liq kiriting", 422, "VALIDATION");
    const row = await prisma.setting.findUnique({ where: { key: "company_info" } });
    const old = row?.value && typeof row.value === "object" && !Array.isArray(row.value) ? row.value : {};
    const value = { ...old, phone } as Prisma.InputJsonValue;
    await prisma.setting.upsert({ where: { key: "company_info" }, create: { key: "company_info", value }, update: { value } });
    await prisma.log.create({
      data: { userId: session.id, screen: "/sozlamalar", action: "UPDATE", description: `Bosh ofis telefoni: ${phone || "o'chirildi"}` },
    });
    return jsonOk({ officePhone: await officePhone() });
  } catch (e) {
    return handleError(e);
  }
}
