import Link from "next/link";
import { Bell, MonitorSmartphone } from "lucide-react";
import { getSession } from "@/lib/auth";
import HelpButton from "@/components/help-button";
import Breadcrumbs from "@/components/breadcrumbs";
import AttendanceButton from "@/components/staff/attendance-button";
import { getMyAttendance } from "@/lib/attendance";
import { pendingDeviceCount } from "@/lib/security/devices";
import { canManageSecurity } from "@/lib/security/route-helpers";
import { unreadNotificationCount } from "@/lib/jobs/notify";

export const dynamic = "force-dynamic";

export default async function Topbar() {
  const session = await getSession();
  if (!session) return null;

  const [unread, attendance, newDevices] = await Promise.all([
    // Ro'yxatdagi (takrorlari yashirilgan) o'qilmaganlar soni bilan bir xil
    unreadNotificationCount(session.id),
    // Xodimga bog'lanmagan akkauntda (masalan bosh admin) tugma chiqmaydi
    getMyAttendance(session.id).catch(() => null),
    // Rahbarga eslatma: tasdiqlanmagan yangi qurilmalar
    canManageSecurity(session) ? pendingDeviceCount().catch(() => 0) : Promise.resolve(0),
  ]);
  return (
    <header className="sticky top-0 z-20 h-16 md:h-[68px] flex items-center gap-2.5 bg-panel/95 backdrop-blur-md border-b border-border pl-[64px] pr-3 md:px-6 print:hidden">
      <div className="flex-1 min-w-0">
        <Breadcrumbs />
      </div>
      {newDevices > 0 && (
        <Link
          href="/sozlamalar/xavfsizlik/qurilmalar"
          className="h-[42px] shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 text-amber-800 hover:bg-amber-100 transition-colors"
          title="Tasdiqlanmagan yangi qurilmalar"
          aria-label={`Tasdiqlanmagan yangi qurilmalar: ${newDevices}`}
          data-device-badge
        >
          <MonitorSmartphone size={16} />
          <span className="text-[13px] font-bold tabular-nums">{newDevices}</span>
        </Link>
      )}
      {attendance && <AttendanceButton initial={attendance} />}
      <Link
        href="/xabarnomalar"
        className="relative w-[42px] h-[42px] shrink-0 rounded-xl border border-border bg-panel grid place-items-center text-ink-soft hover:text-ink hover:bg-panel-2 transition-colors"
        aria-label="Bildirishnomalar"
        title="Bildirishnomalar"
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-danger text-white text-[10px] font-bold rounded-full grid place-items-center px-1 ring-2 ring-panel tabular-nums">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
      {/* Yordam: bilimlar bazasi va savol yuborish */}
      <HelpButton />
    </header>
  );
}
