import { z } from "zod";
import { handleError, jsonErr, jsonOk, requireApiSession } from "@/lib/api";
import { submitHelpQuestion } from "@/lib/help-ticket";

export const dynamic = "force-dynamic";

const schema = z.object({
  message: z.string().trim().min(5, "Savol kamida 5 ta belgidan iborat bo'lsin").max(2000, "Savol 2000 belgidan oshmasin"),
  subject: z.string().trim().max(120).optional(),
  pageUrl: z.string().trim().max(300).optional(),
});

// Takror bosishdan va spamdan himoya: bir foydalanuvchi 10 daqiqada 5 tadan ko'p yubormaydi
const recent = new Map<string, number[]>();

// Yordam savoli: har kirgan foydalanuvchi yubora oladi (alohida ruxsat kerak emas)
export async function POST(req: Request) {
  try {
    const session = await requireApiSession();
    const input = schema.parse(await req.json());
    const now = Date.now();
    const list = (recent.get(session.id) ?? []).filter((t) => now - t < 10 * 60_000);
    if (list.length >= 5) return jsonErr("Juda ko'p savol yuborildi. Birozdan keyin urinib ko'ring.", 429, "RATE_LIMIT");
    recent.set(session.id, [...list, now]);
    return jsonOk(await submitHelpQuestion(session, input));
  } catch (e) {
    return handleError(e);
  }
}
