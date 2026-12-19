// Ichki rejalashtiruvchi — tashqi cron xizmatiga muhtoj bo'lmasin deb,
// server o'zi (doim ishlab turgani uchun) belgilangan vaqtda o'z ichidagi
// vazifalarni chaqiradi. Hozircha: har juma, soat 10:00 (Toshkent vaqti)
// qarzdorlik eslatmasi.
//
// Eslatma: bu — jarayon xotirasidagi oddiy taymer, tashqi cron-service kabi
// kafolatlangan emas (server qayta ishga tushsa, shu daqiqadagi ishga
// tushirish o'tkazib yuborilishi mumkin). Bizning holatimiz uchun — haftada
// bir marta yuboriladigan eslatma — bu yetarli darajada ishonchli.
import { prisma } from "@/lib/prisma";
import { runDebtReminderJob } from "./debt-reminder";
import { runRecurringReminderJob } from "./recurring-reminder";
import { runTaskReminderJob } from "./task-reminder";
import { runLowStockJob } from "./low-stock";
import { runOverdueDebtJob } from "./overdue-debt";

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // har 5 daqiqada tekshiradi
let lastRunDateKey: string | null = null;
let lastRecurringDateKey: string | null = null;
let started = false;

function tashkentNow() {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tashkent",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    weekday: map.weekday, // "Mon".."Sun"
    hour: Number(map.hour),
    minute: Number(map.minute),
    dateKey: new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tashkent",
    }).format(new Date()), // YYYY-MM-DD
  };
}

/** Shu kun uchun ish birinchi marta olinayotgan bo'lsa true (belgi bazada, qayta ishga tushishdan omon qoladi) */
export async function claimDay(key: string, dateKey: string): Promise<boolean> {
  const n = await prisma.$executeRaw`
    INSERT INTO "Setting" (key, value, "updatedAt") VALUES (${key}, to_jsonb(${dateKey}::text), now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()
    WHERE "Setting".value <> EXCLUDED.value`;
  return n === 1;
}

async function tick() {
  const now = tashkentNow();
  // Takroriy to'lovlar va vazifa muddati eslatmasi - har kuni 09:00 dan keyin bir marta
  if (now.hour >= 9 && lastRecurringDateKey !== now.dateKey) {
    lastRecurringDateKey = now.dateKey;
    try {
      const r = await runRecurringReminderJob();
      if (r.reminded > 0) console.log("[scheduler] recurring-reminder:", r);
    } catch (e) {
      console.error("[scheduler] recurring-reminder xato:", e);
    }
    try {
      const r = await runTaskReminderJob();
      if (r.reminded > 0) console.log("[scheduler] task-reminder:", r);
    } catch (e) {
      console.error("[scheduler] task-reminder xato:", e);
    }
    // Kam qoldiq va muddati o'tgan qarz bildirishnomalari (kuniga bir marta)
    try {
      const r = await runLowStockJob();
      if (r.notified > 0) console.log("[scheduler] low-stock:", r);
    } catch (e) {
      console.error("[scheduler] low-stock xato:", e);
    }
    try {
      const r = await runOverdueDebtJob();
      if (r.notified > 0) console.log("[scheduler] overdue-debt:", r);
    } catch (e) {
      console.error("[scheduler] overdue-debt xato:", e);
    }
  }
  // Kunlik hisobot: rahbarga kechki xulosa (soat Sozlamalar'da, kuniga bir marta, belgi bazada)
  try {
    const { dailyReportTick } = await import("@/lib/daily-report"); // dinamik: daily-report claimDay uchun shu faylga bog'liq
    const r = await dailyReportTick();
    if (r && (r.status === "sent" || r.status === "failed")) console.log("[scheduler] daily-report:", r);
  } catch (e) {
    console.error("[scheduler] daily-report xato:", e);
  }
  const isFriday10AM = now.weekday === "Fri" && now.hour === 10;
  if (!isFriday10AM) return;
  if (lastRunDateKey === now.dateKey) return; // shu kuni allaqachon ishga tushgan

  lastRunDateKey = now.dateKey;
  try {
    // Server 10:00-11:00 orasida qayta ishga tushsa (deploy), mijozlarga eslatma ikkinchi marta ketmasin
    if (!(await claimDay("job:debt-reminder", now.dateKey))) return;
    const result = await runDebtReminderJob();
    console.log("[scheduler] debt-reminder ishga tushdi:", result);
  } catch (e) {
    console.error("[scheduler] debt-reminder xato:", e);
  }
}

export function startScheduler() {
  if (started) return; // ikki marta ishga tushmasin
  started = true;
  console.log("[scheduler] ichki rejalashtiruvchi ishga tushdi (har 5 daqiqada tekshiradi)");
  setInterval(() => {
    tick().catch((e) => console.error("[scheduler] tick xato:", e));
  }, CHECK_INTERVAL_MS);
  // Serverning o'zi ochilgan zahoti ham bir marta tekshirib qo'yadi —
  // agar deploy aynan juma 10:00 atrofida bo'lib qolsa, shuni o'tkazib
  // yubormaslik uchun.
  tick().catch((e) => console.error("[scheduler] birinchi tick xato:", e));
}
