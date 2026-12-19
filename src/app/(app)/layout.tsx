import { Suspense } from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import Sidebar from "@/components/sidebar";
import Topbar from "@/components/topbar";
import UpdateBanner from "@/components/update-banner";
import { getSession, hasPermission } from "@/lib/auth";
import TodayTasksReminder from "@/components/tasks/today-reminder";
import { allowedHrefs, canAccessPath } from "@/lib/access";
import { getRoleLabels } from "@/lib/permissions";
import { Ban } from "lucide-react";
import IdleLock from "@/components/security/idle-lock";
import { securityState } from "@/lib/security/service";
import { ToastProvider } from "@/components/toast";
import NavProgress from "@/components/nav-progress";
import { TopbarSkeleton } from "@/components/skeletons";

export const dynamic = "force-dynamic";

export default async function AppShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Sessiya va so'rov sarlavhalari parallel o'qiladi
  const [session, h] = await Promise.all([getSession(), headers()]);
  if (!session) redirect("/login");
  if (session.mustChangePassword) redirect("/parolni-almashtirish");

  // Route-level guard: joriy pathname (middleware'da o'rnatilgan)
  const pathname = h.get("x-pathname") ?? "/";
  // Kuryerning bosh sahifasi - "Mening yetkazishlarim"
  if (pathname === "/" && !hasPermission(session, "dashboard.read") && hasPermission(session, "delivery.read")) redirect("/yetkazishlar");

  const hrefs = Array.from(allowedHrefs(session));

  const allowed = canAccessPath(session, pathname);
  // Faolliksiz qulf: qulflangan sessiyada sahifa ma'lumoti ko'rsatilmaydi
  const [sec, roleLabels] = await Promise.all([securityState(session.sid, session.id, true), getRoleLabels()]);

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-xl focus:bg-panel focus:px-4 focus:py-2.5 focus:text-[13px] focus:font-bold focus:text-primary focus:shadow-pop focus:border focus:border-border"
      >
        Asosiy mazmunga o&apos;tish
      </a>
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      <UpdateBanner />
      <div className="flex min-h-dvh" data-user-id={session.id}>
        {hasPermission(session, "tasks.read") && <TodayTasksReminder />}
        <Sidebar allowedHrefs={hrefs} user={{ name: session.name, roleLabel: roleLabels[session.role] }} />
        {/* min-w-0 - keng kontent (masalan Kanban) butun sahifani yonga
            surmasin: u faqat o'z overflow-x-auto konteyneri ichida aylanadi. */}
        <div className="flex-1 min-w-0 max-w-full">
          {/* Yuqori panel o'z so'rovlarini kutayotganda sahifa to'xtab qolmasin */}
          <Suspense fallback={<TopbarSkeleton />}>
            <Topbar />
          </Suspense>
          <main id="main" tabIndex={-1} className="p-4 md:p-6 outline-none">
            {sec.reauthRequired ? null : allowed ? (
              children
            ) : (
              <div className="max-w-md mx-auto mt-20 panel p-8 text-center">
                <div className="w-14 h-14 rounded-2xl bg-rose-50 text-danger grid place-items-center mx-auto mb-4">
                  <Ban size={22} />
                </div>
                <h2 className="text-xl font-bold mb-2">Ruxsat yo&apos;q</h2>
                <p className="text-sm text-ink-soft">
                  Bu bo&apos;limga sizning rolingizda kirishga ruxsat yo&apos;q. Kerak
                  bo&apos;lsa rahbariyat bilan bog&apos;laning.
                </p>
              </div>
            )}
          </main>
        </div>
      </div>
      <ToastProvider />
      {sec.twoFactor && <IdleLock initialLocked={sec.reauthRequired} initialLinked={sec.telegramLinked} />}
    </>
  );
}
