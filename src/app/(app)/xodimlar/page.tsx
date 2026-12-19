import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import ClickableRow from "@/components/clickable-row";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import SectionTabs from "@/components/section-tabs";
import { cn, formatMoney, formatDate, formatPhone } from "@/lib/utils";
import EmptyState from "@/components/empty-state";
import { Users } from "lucide-react";
import { getRoleLabels } from "@/lib/permissions";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import { fmtDateTime } from "@/lib/date-format";
import { parseWorkSchedule, summarizeWorkSchedule } from "@/lib/staff-core";
import { STAFF_TABS } from "@/components/staff/staff-tabs";
import AddCounterpartyButton from "../kontragentlar/add-counterparty-button";
import type { Prisma } from "@prisma/client";

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string;
    sort?: string;
    size?: string; holat?: string; hisob?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const canPayroll = hasPermission(session, "payroll.read");
  const canWrite = hasPermission(session, "employees.write");
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const holat = sp.holat === "ketgan" || sp.holat === "hammasi" ? sp.holat : "faol";
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/xodimlar?${qs}` : "/xodimlar";
  }

  const cpWhere: Prisma.CounterpartyWhereInput = {
    deletedAt: null,
    ...(holat === "faol" ? { status: { not: "inactive" } } : holat === "ketgan" ? { status: "inactive" } : {}),
  };
  const where: Prisma.EmployeeWhereInput = {
    AND: [
      { counterparty: { is: cpWhere } },
      sp.hisob === "bor" ? { userId: { not: null } } : sp.hisob === "yoq" ? { userId: null } : {},
      sp.q
        ? {
            OR: [
              { position: { contains: sp.q, mode: "insensitive" } },
              { user: { is: { username: { contains: sp.q, mode: "insensitive" } } } },
              {
                counterparty: {
                  is: {
                    OR: [
                      { name: { contains: sp.q, mode: "insensitive" } },
                      { phone: { contains: sp.q, mode: "insensitive" } },
                      { telegram: { contains: sp.q, mode: "insensitive" } },
                    ],
                  },
                },
              },
            ],
          }
        : {},
    ],
  };

  const [visible, totalCount, roleLabel] = await Promise.all([
    prisma.employee.findMany({
      where,
      include: {
        counterparty: true,
        user: { select: { username: true, role: true, isActive: true, mustChangePassword: true, lastLoginAt: true, customRole: { select: { label: true } } } },
      },
      orderBy:
        sp.sort === "name_desc" ? { counterparty: { name: "desc" } }
        : sp.sort === "new" ? { startDate: { sort: "desc", nulls: "last" } }
        : sp.sort === "old" ? { startDate: { sort: "asc", nulls: "last" } }
        : sp.sort === "salary" && canPayroll ? { baseSalary: "desc" }
        : sp.sort === "login" ? { user: { lastLoginAt: { sort: "desc", nulls: "last" } } }
        : { counterparty: { name: "asc" } },
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
    }),
    prisma.employee.count({ where }),
    getRoleLabels(),
  ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div>
      <PageHeader
        title="Xodimlar"
        subtitle={`${totalCount} ta xodim`}
        actions={canWrite && visible.length > 0 ? <AddCounterpartyButton defaultType="EMPLOYEE" lockType viaStaff label="Xodim qo'shish" title="Yangi xodim" /> : undefined}
      />
      <SectionTabs tabs={STAFF_TABS} />
      <ListToolbar
        settings={{ pageKey: "xodimlar", title: "Xodimlar", sizes: [20, 50, 100], defaultSize: 20, sorts: [
          { key: "name", label: "Ism (A-Z)" },
          { key: "name_desc", label: "Ism (Z-A)" },
          { key: "new", label: "Yangi kirganlar avval" },
          { key: "old", label: "Eski xodimlar avval" },
          ...(canPayroll ? [{ key: "salary", label: "Oyligi ko'pi avval" }] : []),
          { key: "login", label: "Oxirgi kirgani avval" },
        ], defaultSort: "name" }}
        searchPlaceholder="Ism, lavozim, telefon yoki login…"
        selects={[
          {
            key: "holat",
            label: "Holati",
            options: [
              { value: "", label: "Ishlayotganlar" },
              { value: "ketgan", label: "Ishdan ketganlar" },
              { value: "hammasi", label: "Barchasi" },
            ],
          },
          {
            key: "hisob",
            label: "Tizimga kirish",
            options: [
              { value: "", label: "Barchasi" },
              { value: "bor", label: "Hisobi bor" },
              { value: "yoq", label: "Hisobi yo'q" },
            ],
          },
        ]}
      />

      <div className="panel overflow-x-auto">
        {visible.length === 0 ? (
          sp.q || sp.hisob || holat !== "faol" ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              message="Qidiruv yoki filtrlarni o'zgartirib ko'ring"
              icon={<Users size={22} />}
              action={<Link href="/xodimlar" className="btn-soft">Filtrni tozalash</Link>}
            />
          ) : (
            <EmptyState
              title="Xodimlar yo'q"
              message={canWrite ? "Birinchi xodimni qo'shing" : "Hozircha xodim qo'shilmagan"}
              icon={<Users size={22} />}
              action={canWrite ? <AddCounterpartyButton defaultType="EMPLOYEE" lockType viaStaff label="Xodim qo'shish" title="Yangi xodim" /> : undefined}
            />
          )
        ) : (
        <table className="w-full text-[13px]" data-page-table="xodimlar">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="text-left px-5 py-3">Ismi</th>
              <th className="text-left px-5 py-3">Telefon</th>
              <th className="text-left px-5 py-3">Ish jadvali</th>
              <th className="text-left px-5 py-3">Tizimga kirish</th>
              {canPayroll && <th className="text-right px-5 py-3">Oylik</th>}
              <th className="text-left px-5 py-3">Boshlagan</th>
              <th className="text-left px-5 py-3">Oxirgi kirish</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((e) => {
              const href = `/xodimlar/${encodeURIComponent(e.counterpartyId)}`;
              const schedule = summarizeWorkSchedule(parseWorkSchedule(e.workSchedule));
              const inactive = e.counterparty.status === "inactive";
              const u = e.user;
              return (
                <ClickableRow key={e.counterpartyId} href={href} className={cn("border-b border-border/50 hover:bg-panel-2 transition-colors", inactive && "opacity-60")}>
                  <td className="px-5 py-3">
                    <Link href={href} className="font-semibold hover:text-primary hover:underline">
                      {e.counterparty.name}
                    </Link>
                    <div className="text-xs text-ink-soft">
                      {e.position ?? ""}
                      {inactive && <span className="ml-1 chip bg-slate-100 text-slate-600 dark:text-slate-300">Ishdan ketgan</span>}
                    </div>
                  </td>
                  <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{e.counterparty.phone ? <a href={`tel:${e.counterparty.phone}`} className="hover:text-primary">{formatPhone(e.counterparty.phone)}</a> : "-"}</td>
                  <td className="px-5 py-3 text-ink-soft text-xs">
                    {schedule.length ? schedule.map((l) => <div key={l}>{l}</div>) : "-"}
                  </td>
                  <td className="px-5 py-3">
                    {u ? (
                      <div className="flex flex-col items-start gap-0.5">
                        <span className="font-mono text-xs">{u.username}</span>
                        <span className="flex flex-wrap gap-1">
                          <span className="chip bg-slate-100 text-slate-700">{u.customRole?.label ?? roleLabel[u.role].replace(" (eski)", "")}</span>
                          {!u.isActive && <span className="chip bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30">Bloklangan</span>}
                          {u.isActive && u.mustChangePassword && (
                            <span className="chip bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">Vaqtinchalik parol</span>
                          )}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-ink-soft">Hisob yo&apos;q</span>
                    )}
                  </td>
                  {canPayroll && (
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="font-semibold">{formatMoney(e.baseSalary, e.salaryCurrency)}</div>
                      <div className="text-xs text-ink-soft">
                        {e.salaryType === "FIXED" ? "Belgilangan" : e.salaryType === "KPI" ? `KPI ${e.kpiPercentage}%` : `Aralash ${e.kpiPercentage}%`}
                      </div>
                    </td>
                  )}
                  <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{e.startDate ? formatDate(e.startDate) : "-"}</td>
                  <td className="px-5 py-3 text-ink-soft text-xs whitespace-nowrap">
                    {u ? (u.lastLoginAt ? fmtDateTime(u.lastLoginAt.toISOString()) : "hali kirmagan") : "-"}
                  </td>
                </ClickableRow>
              );
            })}
          </tbody>
        </table>
        )}
        <Pagination page={pageNum} totalPages={totalPages} totalCount={totalCount} pageSize={pageSize} buildHref={(p) => hrefWith({ page: String(p) })} />
      </div>
    </div>
  );
}
