import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import LinkPending from "@/components/link-pending";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import EmptyState from "@/components/empty-state";
import { getSession, hasPermission } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { isReadBy, notificationKey, readFor, stateInclude, unreadFor, visibleTo } from "@/lib/jobs/notify";
import { Bell } from "lucide-react";
import type { Prisma, NotificationType } from "@prisma/client";
import NotificationList, { type NotificationRowData } from "./notification-list";

export const dynamic = "force-dynamic";

const SORTS = [
  { key: "new", label: "Yangisi avval" },
  { key: "old", label: "Eskisi avval" },
  { key: "unread", label: "O'qilmaganlar avval" },
];
const TYPES: { value: NotificationType; label: string }[] = [
  { value: "DANGER", label: "Muhim (qizil)" },
  { value: "WARNING", label: "Ogohlantirish" },
  { value: "INFO", label: "Ma'lumot" },
  { value: "SUCCESS", label: "Muvaffaqiyat" },
];

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ f?: string; q?: string; type?: string; sort?: string; size?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const me = session?.id ?? "__none__";
  const sort = SORTS.some((s) => s.key === sp.sort) ? sp.sort! : "new";
  const size = parsePageSize(sp.size, [20, 50, 100], 20);

  const where: Prisma.NotificationWhereInput = {
    AND: [
      visibleTo(me),
      ...(sp.f === "unread" ? [unreadFor(me)] : sp.f === "read" ? [readFor(me)] : []),
      ...(sp.type && TYPES.some((t) => t.value === sp.type) ? [{ type: sp.type as NotificationType }] : []),
      ...(sp.q
        ? [{ OR: [{ title: { contains: sp.q, mode: "insensitive" as const } }, { body: { contains: sp.q, mode: "insensitive" as const } }] }]
        : []),
    ],
  };

  const all = await prisma.notification.findMany({
    where,
    include: stateInclude(me),
    orderBy: { createdAt: sort === "old" ? "asc" : "desc" },
    take: 2000,
  });
  // Bir xil xabar (sarlavha + matn + havola) takror yozilgan bo'lsa - bittasi.
  // Hisoblagich ham (yuqori paneldagi qo'ng'iroq) shu qoida bilan sanaydi.
  const seen = new Set<string>();
  let list = all.filter((n) => {
    const k = notificationKey(n);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (sort === "unread") list = [...list.filter((n) => !isReadBy(n)), ...list.filter((n) => isReadBy(n))];

  const unreadRows = await prisma.notification.findMany({
    where: unreadFor(me),
    select: { title: true, body: true, link: true },
    take: 2000,
  });
  const unread = new Set(unreadRows.map(notificationKey)).size;

  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(Math.max(1, Number(sp.page) || 1), totalPages);
  const pageRows: NotificationRowData[] = list.slice((page - 1) * size, page * size).map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link,
    read: isReadBy(n),
    createdAt: n.createdAt.toISOString(),
    shared: !n.userId,
  }));

  const buildHref = (p: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, page: p > 1 ? String(p) : undefined })) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/xabarnomalar?${qs}` : "/xabarnomalar";
  };
  const tab = (key: string | undefined, label: string) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, f: key, page: undefined })) if (v) params.set(k, v);
    const qs = params.toString();
    return (
      <Link
        href={qs ? `/xabarnomalar?${qs}` : "/xabarnomalar"}
        className={cn(
          "px-3 py-1.5 min-h-8 inline-flex items-center rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
          sp.f === key || (!sp.f && !key) ? "bg-inverse text-inverse-ink" : "text-slate-600 hover:text-ink hover:bg-slate-100"
        )}
        aria-current={sp.f === key || (!sp.f && !key) ? "page" : undefined}
      >
        <LinkPending>{label}</LinkPending>
      </Link>
    );
  };
  const filtersActive = !!(sp.q || sp.type || sp.f);

  return (
    <div className="max-w-4xl">
      <PageHeader title="Bildirishnomalar" subtitle={unread > 0 ? `${unread} ta o'qilmagan` : "Hammasi o'qilgan"} />
      <ListToolbar
        searchPlaceholder="Sarlavha yoki matn bo'yicha qidirish…"
        selects={[{ key: "type", label: "Turi", options: TYPES }]}
        settings={{ pageKey: "xabarnomalar", title: "Bildirishnomalar", sorts: SORTS, defaultSort: "new", sizes: [20, 50, 100], defaultSize: 20, noColumns: true }}
      />
      <div className="flex items-center gap-1 mb-3">
        {tab(undefined, "Hammasi")}
        {tab("unread", `O'qilmagan${unread > 0 ? ` (${unread})` : ""}`)}
        {tab("read", "O'qilgan")}
      </div>
      <div className="panel overflow-hidden">
        {pageRows.length === 0 ? (
          filtersActive ? (
            <EmptyState
              icon={<Bell size={22} />}
              title="Filtr bo'yicha hech narsa topilmadi"
              action={
                <Link href="/xabarnomalar" className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState icon={<Bell size={22} />} title="Bildirishnoma yo'q" message="Yangi buyurtma, vazifa muddati, kam qoldiq va qarz eslatmalari shu yerda ko'rinadi." />
          )
        ) : (
          <NotificationList rows={pageRows} unread={unread} canDeleteShared={hasPermission(session, "settings.write")} />
        )}
        <Pagination page={page} totalPages={totalPages} totalCount={list.length} pageSize={size} buildHref={buildHref} />
      </div>
    </div>
  );
}
