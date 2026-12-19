// Next.js server ishga tushganda bir marta chaqiriladi. Shu yerda ichki
// rejalashtiruvchini (juma kuni qarz eslatmasi va h.k.) ishga tushiramiz -
// shunda tashqi cron xizmatiga ehtiyoj qolmaydi.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("@/lib/jobs/scheduler");
    startScheduler();
    // Faqat production: lokal kompyuterdan jonli botning sozlamasiga tegilmaydi
    if (process.env.NODE_ENV === "production") {
      const { ensureWebhook, isTelegramConfigured } = await import("@/lib/telegram");
      if (isTelegramConfigured()) {
        ensureWebhook()
          .then((r) => console.log("[bot] webhook:", r))
          .catch((e) => console.error("[bot] webhook tekshirilmadi:", e instanceof Error ? e.message : e));
      }
    }
  }
}
