import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import SectionTabs from "@/components/section-tabs";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import EmptyState from "@/components/empty-state";
import { STAFF_TABS } from "@/components/staff/staff-tabs";
import { AddAttendanceButton, AttendanceRowActions } from "@/components/staff/attendance-admin";
import { tashkentToday } from "@/lib/finance-core";
import { cn } from "@/lib/utils";
import { fmtDate, fmtMonth } from "@/lib/date-format";
import { Clock } from "lucide-react";
import { WEEKDAY_SHORT, attendanceSummary, fmtDuration, hoursToMinutes, lateMinutes, parseWorkSchedule, tashkentClock, type WorkDay } from "@/lib/staff-core";

export const dynamic = "force-dynamic";

function shiftMonth(m: string, delta: number) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; oy?: string; kech?: string; sort?: string; size?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "employees.write");
  const today = tashkentToday();
  const current = today.slice(0, 7);
  const month = sp.oy && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.oy) && sp.oy <= current ? sp.oy : current;
  const from = new Date(`${month}-01T00:00:00+05:00`);
  const to = new Date(`${shiftMonth(month, 1)}-01T00:00:00+05:00`);
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 50);
  const pageNum = Math.max(1, Number(sp.page) || 1);

  const where: Prisma.AttendanceWhereInput = {
    clockIn: { gte: from, lt: to },
    ...(sp.q ? { employee: { counterparty: { name: { contains: sp.q, mode: "insensitive" } } } } : {}),
  };
  // Oy bo'yicha barcha yozuvlar (cheklovsiz) - xulosa to'g'ri chiqishi uchun
  const dayStart = new Date(`${today}T00:00:00+05:00`);
  const dayEnd = new Date(dayStart.getTime() + 24 * 3600 * 1000);
  const [rows, employeeList, todayRows] = await Promise.all([
    prisma.attendance.findMany({
      where,
      orderBy: { clockIn: "desc" },
      select: {
        id: true,
        employeeId: true,
        clockIn: true,
        clockOut: true,
        totalHours: true,
        employee: { select: { workSchedule: true, counterparty: { select: { name: true } } } },
      },
    }),
    // Yozuvi yo'q xodimlar ham xulosada ko'rinishi uchun barcha faol xodimlar olinadi
    prisma.employee.findMany({
      where: { counterparty: { is: { deletedAt: null } } },
      select: { counterpartyId: true, workSchedule: true, counterparty: { select: { name: true, status: true } } },
      orderBy: { counterparty: { name: "asc" } },
    }),
    prisma.attendance.findMany({
      where: { clockIn: { gte: dayStart, lt: dayEnd } },
      orderBy: { clockIn: "asc" },
      select: { employeeId: true, clockIn: true, clockOut: true },
    }),
  ]);
  const activeEmployees = employeeList.filter((e) => e.counterparty.status !== "inactive");

  const schedules = new Map<string, WorkDay[]>();
  const byEmployee = new Map<string, { name: string; schedule: WorkDay[]; rows: typeof rows }>();
  for (const r of rows) {
    const id = r.employeeId;
    if (!schedules.has(id)) schedules.set(id, parseWorkSchedule(r.employee.workSchedule));
    const g = byEmployee.get(id) ?? { name: r.employee.counterparty.name, schedule: schedules.get(id)!, rows: [] };
    g.rows.push(r);
    byEmployee.set(id, g);
  }
  // Bu oy yozuvi bo'lmagan faol xodimlar ham 0 kun bilan chiqadi
  const q = (sp.q ?? "").trim().toLowerCase();
  for (const e of activeEmployees) {
    if (byEmployee.has(e.counterpartyId)) continue;
    if (q && !e.counterparty.name.toLowerCase().includes(q)) continue;
    byEmployee.set(e.counterpartyId, { name: e.counterparty.name, schedule: parseWorkSchedule(e.workSchedule), rows: [] });
  }
  const summary = [...byEmployee.entries()]
    .map(([id, g]) => ({ id, name: g.name, hasSchedule: g.schedule.length > 0, ...attendanceSummary(g.rows, g.schedule) }))
    .sort((a, b) => (sp.sort === "name" ? a.name.localeCompare(b.name) : b.lateMinutes - a.lateMinutes || a.name.localeCompare(b.name)));

  const records = rows
    .map((r) => {
      const c = tashkentClock(r.clockIn);
      return { r, c, late: lateMinutes(schedules.get(r.employeeId) ?? [], c.weekday, c.time) };
    })
    .filter((x) => sp.kech !== "1" || x.late > 0);
  if (sp.sort === "old") records.reverse();
  else if (sp.sort === "late") records.sort((a, b) => b.late - a.late);
  else if (sp.sort === "name") records.sort((a, b) => a.r.employee.counterparty.name.localeCompare(b.r.employee.counterparty.name));
  const totalRecords = records.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const pageRecords = records.slice((pageNum - 1) * pageSize, pageNum * pageSize);

  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/xodimlar/davomat?${qs}` : "/xodimlar/davomat";
  }

  const monthOptions = Array.from({ length: 24 }, (_, i) => shiftMonth(current, -i)).map((m) => ({
    value: m === current ? "" : m,
    label: m === current ? `${fmtMonth(m)} (joriy)` : fmtMonth(m),
  }));
  const filtered = !!(sp.q || sp.kech || sp.oy);

  // Bugun: kim ishda, kim kelmadi, kim kechikdi
  const firstToday = new Map<string, Date>();
  const stillIn = new Set<string>();
  for (const r of todayRows) {
    if (!firstToday.has(r.employeeId)) firstToday.set(r.employeeId, r.clockIn);
    if (!r.clockOut) stillIn.add(r.employeeId);
  }
  const absent = activeEmployees.filter((e) => !firstToday.has(e.counterpartyId));
  const lateToday = activeEmployees.filter((e) => {
    const t = firstToday.get(e.counterpartyId);
    if (!t) return false;
    const c = tashkentClock(t);
    return lateMinutes(parseWorkSchedule(e.workSchedule), c.weekday, c.time) > 0;
  });

  return (
    <div>
      <PageHeader
        title="Davomat"
        subtitle={`${fmtMonth(month)} - ${rows.length} ta yozuv`}
        actions={
          canWrite && (rows.length > 0 || filtered) ? (
            <AddAttendanceButton today={today} employees={employeeList.map((e) => ({ id: e.counterpartyId, name: e.counterparty.name }))} />
          ) : undefined
        }
      />
      <SectionTabs tabs={STAFF_TABS} />
      {activeEmployees.length > 0 && (
        <section aria-labelledby="davomat-bugun" className="panel p-4 mb-4">
          <h2 id="davomat-bugun" className="text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-2">
            Bugun, {fmtDate(today)}
          </h2>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
            <span>
              <b className="tabular-nums text-success">{stillIn.size}</b> ishda
            </span>
            <span>
              <b className="tabular-nums">{firstToday.size - stillIn.size}</b> ketgan
            </span>
            <span>
              <b className={cn("tabular-nums", lateToday.length > 0 && "text-danger")}>{lateToday.length}</b> kechikdi
            </span>
            <span>
              <b className={cn("tabular-nums", absent.length > 0 && "text-warning")}>{absent.length}</b> hali kelmadi
            </span>
          </div>
          {absent.length > 0 && (
            <p className="mt-2 text-xs text-ink-soft">
              Kelmaganlar:{" "}
              {absent.slice(0, 8).map((e, i) => (
                <span key={e.counterpartyId}>
                  {i > 0 && ", "}
                  <Link href={`/xodimlar/${encodeURIComponent(e.counterpartyId)}`} className="hover:text-primary hover:underline">
                    {e.counterparty.name}
                  </Link>
                </span>
              ))}
              {absent.length > 8 && ` va yana ${absent.length - 8} ta`}
            </p>
          )}
        </section>
      )}
      <ListToolbar
        settings={{
          pageKey: "xodimlar-davomad",
          title: "Davomat",
          sizes: [20, 50, 100],
          defaultSize: 50,
          sorts: [
            { key: "new", label: "Avval yangilari" },
            { key: "old", label: "Avval eskilari" },
            { key: "late", label: "Kechikishi ko'pi avval" },
            { key: "name", label: "Xodim (A-Z)" },
          ],
          defaultSort: "new",
        }}
        searchPlaceholder="Xodim ismi, masalan: Aziz…"
        selects={[
          { key: "oy", label: "Oy", options: monthOptions },
          {
            key: "kech",
            label: "Yozuvlar",
            options: [
              { value: "", label: "Barchasi" },
              { value: "1", label: "Faqat kechikkanlar" },
            ],
          },
        ]}
      />

      {rows.length === 0 ? (
        <div className="panel mb-4">
          {filtered ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              message="Boshqa oyni tanlang yoki qidiruvni tozalang"
              icon={<Clock size={22} />}
              action={
                <Link href="/xodimlar/davomat" className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="Bu oy uchun davomat yozuvlari yo'q"
              message="Xodimlar o'zlari «Ishga keldim» tugmasi bilan belgilaydi; kerak bo'lsa rahbar qo'lda qo'shadi"
              icon={<Clock size={22} />}
              action={
                canWrite ? (
                  <AddAttendanceButton today={today} employees={employeeList.map((e) => ({ id: e.counterpartyId, name: e.counterparty.name }))} />
                ) : undefined
              }
            />
          )}
        </div>
      ) : (
        <>
          <div className="panel overflow-x-auto mb-4">
            <table className="w-full text-[13px]" data-page-table="xodimlar-davomad">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-5 py-3">Xodim</th>
                  <th className="text-right px-5 py-3">Kelgan kun</th>
                  <th className="text-right px-5 py-3">Ishlagan vaqt</th>
                  <th className="text-right px-5 py-3">Kechikkan kun</th>
                  <th className="text-right px-5 py-3">Jami kechikish</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((s) => (
                  <tr key={s.id} className="border-b border-border/50">
                    <td className="px-5 py-2.5">
                      <Link href={`/xodimlar/${encodeURIComponent(s.id)}`} className="font-semibold hover:text-primary hover:underline">
                        {s.name}
                      </Link>
                      {!s.hasSchedule && <span className="ml-2 text-[11px] text-ink-soft">ish jadvali yo&apos;q</span>}
                    </td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.days}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap">{fmtDuration(s.minutes)}</td>
                    <td className={cn("px-5 py-2.5 text-right tabular-nums", s.lateDays > 0 && "text-danger font-semibold")}>
                      {s.hasSchedule ? s.lateDays : "-"}
                    </td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.lateMinutes > 0 ? `${s.lateMinutes} daq.` : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="panel overflow-x-auto">
            {pageRecords.length === 0 ? (
              <EmptyState
                title="Filtr bo'yicha hech narsa topilmadi"
                message="Kechikkan yozuvlar yo'q"
                icon={<Clock size={22} />}
                action={
                  <Link href={hrefWith({ kech: undefined, page: undefined })} className="btn-soft">
                    Filtrni tozalash
                  </Link>
                }
              />
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                    <th className="text-left px-5 py-3">Xodim</th>
                    <th className="text-left px-5 py-3">Sana</th>
                    <th className="text-left px-5 py-3">Keldi</th>
                    <th className="text-left px-5 py-3">Ketdi</th>
                    <th className="text-right px-5 py-3">Ishlagan vaqt</th>
                    <th className="text-right px-5 py-3">Kechikish</th>
                    {canWrite && <th className="text-right px-5 py-3">Amal</th>}
                  </tr>
                </thead>
                <tbody>
                  {pageRecords.map(({ r, c, late }) => (
                    <tr key={r.id} className="border-b border-border/50">
                      <td className="px-5 py-2.5">
                        <Link href={`/xodimlar/${encodeURIComponent(r.employeeId)}`} className="font-semibold hover:text-primary hover:underline">
                          {r.employee.counterparty.name}
                        </Link>
                      </td>
                      <td className="px-5 py-2.5 whitespace-nowrap">
                        {fmtDate(c.date)} <span className="text-xs text-ink-soft">{WEEKDAY_SHORT[c.weekday]}</span>
                      </td>
                      <td className="px-5 py-2.5 tabular-nums">{c.time}</td>
                      <td className="px-5 py-2.5 tabular-nums">{r.clockOut ? tashkentClock(r.clockOut).time : "-"}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {r.clockOut ? fmtDuration(hoursToMinutes(r.totalHours)) : <span className="chip bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30">Ishda</span>}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        {late > 0 ? <span className="chip bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30">{late} daq.</span> : <span className="text-ink-soft">-</span>}
                      </td>
                      {canWrite && (
                        <td className="px-5 py-2.5">
                          <AttendanceRowActions
                            today={today}
                            draft={{
                              id: r.id,
                              employeeId: r.employeeId,
                              employeeName: r.employee.counterparty.name,
                              date: c.date,
                              clockIn: c.time,
                              clockOut: r.clockOut ? tashkentClock(r.clockOut).time : null,
                            }}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Pagination page={pageNum} totalPages={totalPages} totalCount={totalRecords} pageSize={pageSize} buildHref={(p) => hrefWith({ page: String(p) })} />
          </div>
        </>
      )}
    </div>
  );
}
