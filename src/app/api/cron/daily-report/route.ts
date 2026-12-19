// Kunlik hisobot (OS-126): asosiy yuborish ichki rejalovchida (jobs/scheduler.ts). Bu manzil faqat QO'LDA ishga tushirish
// uchun (CRON_SECRET bilan); tashqi cron shart emas.
// Idempotent: sozlangan soatdan keyin bir kunda BIR marta rahbarga xulosa ketadi, qolgan chaqiruvlar "already".
//   GET|POST /api/cron/daily-report            (header: x-cron-secret yoki ?secret=)
//   ?force=1   - soatni kutmasdan (qo'lda tekshirish), baribir kuniga bir marta
//   ?resend=1  - bugun yuborilgan bo'lsa ham qayta yuborish
import { jsonErr, jsonOk } from "@/lib/api";
import { runDailyReportJob } from "@/lib/daily-report";
import { sameHash } from "@/lib/two-factor";

async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  const provided = req.headers.get("x-cron-secret") ?? url.searchParams.get("secret") ?? "";
  if (!secret || !sameHash(provided, secret)) return jsonErr("Ruxsat yo'q", 401);

  const flag = (k: string) => ["1", "true"].includes(url.searchParams.get(k) ?? "");
  try {
    return jsonOk(await runDailyReportJob({ force: flag("force"), resend: flag("resend") }));
  } catch (e) {
    console.error("[cron] daily-report xato:", e);
    return jsonErr("Kunlik hisobotni yuborib bo'lmadi", 500);
  }
}

export const GET = handle;
export const POST = handle;
