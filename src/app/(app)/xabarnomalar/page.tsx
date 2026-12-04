import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { getSession } from "@/lib/auth";
import { cn, formatDateTime, relativeTime } from "@/lib/utils";
import { Bell, CheckCheck } from "lucide-react";

export const dynamic = "force-dynamic";

function visibleTo(userId: string) {
  return { OR: [{ userId: null }, { userId }] };
}

async function markAllRead() {
  "use server";
  const session = await getSession();
  if (!session) return;
  await prisma.notification.updateMany({
    where: { ...visibleTo(session.id), readAt: null },
    data: { readAt: new Date() },
  });
  revalidatePath("/", "layout");
}

async function openNotification(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;
  const id = String(formData.get("id") ?? "");
  const n = await prisma.notification.findFirst({ where: { id, ...visibleTo(session.id) } });
  if (!n) return;
  if (!n.readAt) await prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
  revalidatePath("/", "layout");
  if (n.link) redirect(n.link);
}

const DOT: Record<string, string> = {
  DANGER: "bg-danger",
  WARNING: "bg-warning",
  SUCCESS: "bg-success",
  INFO: "bg-info",
};

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const sp = await searchParams;
  const session = await getSession();
  const where = {
    ...visibleTo(session?.id ?? "__none__"),
    ...(sp.f === "unread" ? { readAt: null } : {}),
  };
  const [all, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.notification.count({ where: { ...visibleTo(session?.id ?? "__none__"), readAt: null } }),
  ]);
  // Bir xil xabar (sarlavha + matn + havola) takror yozilgan bo'lsa - bittasi
  const seen = new Set<string>();
  const notifs = all
    .filter((n) => {
      const k = `${n.title}|${n.body ?? ""}|${n.link ?? ""}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 50);

  const tab = (key: string | undefined, label: string) => (
    <Link
      href={key ? `/xabarnomalar?f=${key}` : "/xabarnomalar"}
      className={cn(
        "px-3 py-1.5 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
        sp.f === key ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]" : "text-slate-600 hover:text-ink hover:bg-slate-100"
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Bildirishnomalar"
        subtitle={unread > 0 ? `${unread} ta o'qilmagan` : "Hammasi o'qilgan"}
        actions={
          unread > 0 ? (
            <form action={markAllRead}>
              <button type="submit" className="btn-soft">
                <CheckCheck size={15} /> Hammasini o&apos;qilgan qilish
              </button>
            </form>
          ) : null
        }
      />
      <div className="flex items-center gap-1 mb-3">
        {tab(undefined, "Hammasi")}
        {tab("unread", `O'qilmagan${unread > 0 ? ` (${unread})` : ""}`)}
      </div>
      <div className="panel overflow-hidden">
        {notifs.length === 0 ? (
          <div className="p-12 text-center">
            <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 text-blue-600 grid place-items-center mb-3">
              <Bell size={20} />
            </div>
            <p className="font-semibold text-[15px]">Bildirishnoma yo&apos;q</p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {notifs.map((n) => (
              <li key={n.id}>
                <form action={openNotification}>
                  <input type="hidden" name="id" value={n.id} />
                  <button
                    type="submit"
                    className={cn(
                      "w-full text-left px-5 py-3.5 flex items-start gap-3 hover:bg-panel-2 transition-colors",
                      !n.readAt && "bg-blue-50/40"
                    )}
                  >
                    <span className={cn("w-2 h-2 rounded-full mt-[7px] shrink-0", DOT[n.type] ?? "bg-info", n.readAt && "opacity-40")} />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-start justify-between gap-3">
                        <span className={cn("text-[13px]", n.readAt ? "font-semibold text-ink-soft" : "font-bold text-ink")}>{n.title}</span>
                        <span className="text-xs text-ink-soft whitespace-nowrap tabular-nums" title={formatDateTime(n.createdAt)}>
                          {relativeTime(n.createdAt)}
                        </span>
                      </span>
                      {n.body && <span className="block text-[13px] text-ink-soft mt-0.5 whitespace-pre-line">{n.body}</span>}
                    </span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
