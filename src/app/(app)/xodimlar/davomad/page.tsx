import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import SectionTabs from "@/components/section-tabs";
import ListToolbar from "@/components/list-toolbar";
import { STAFF_TABS } from "@/components/staff/staff-tabs";
import { tashkentToday } from "@/lib/finance-core";
import { cn } from "@/lib/utils";
import { fmtDate } from "@/lib/date-format";
import { WEEKDAY_SHORT, attendanceSummary, fmtDuration, hoursToMinutes, lateMinutes, parseWorkSchedule, tashkentClock, type WorkDay } from "@/lib/staff-core";

export const dynamic = "force-dynamic";

const MONTHS = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];

function monthLabel(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return `${MONTHS[mo - 1]} ${y}`;
}

function shiftMonth(m: string, delta: number) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ q?: string; oy?: string; kech?: string }> }) {
  const sp = await searchParams;
  const current = tashkentToday().slice(0, 7);
  const month = sp.oy && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.oy) && sp.oy <= current ? sp.oy : current;
  const from = new Date(`${month}-01T00:00:00+05:00`);
  const to = new Date(`${shiftMonth(month, 1)}-01T00:00:00+05:00`);

  const where: Prisma.AttendanceWhereInput = {
    clockIn: { gte: from, lt: to },
    ...(sp.q ? { employee: { counterparty: { name: { contains: sp.q, mode: "insensitive" } } } } : {}),
  };
  const rows = await prisma.attendance.findMany({
    where,
    orderBy: { clockIn: "desc" },
    take: 2000,
    include: { employee: { select: { counterpartyId: true, workSchedule: true, counterparty: { select: { name: true } } } } },
  });

  const schedules = new Map<string, WorkDay[]>();
  const byEmployee = new Map<string, { name: string; schedule: WorkDay[]; rows: typeof rows }>();
  for (const r of rows) {
    const id = r.employee.counterpartyId;
    if (!schedules.has(id)) schedules.set(id, parseWorkSchedule(r.employee.workSchedule));
    const g = byEmployee.get(id) ?? { name: r.employee.counterparty.name, schedule: schedules.get(id)!, rows: [] };
    g.rows.push(r);
    byEmployee.set(id, g);
  }
  const summary = [...byEmployee.entries()]
    .map(([id, g]) => ({ id, name: g.name, hasSchedule: g.schedule.length > 0, ...attendanceSummary(g.rows, g.schedule) }))
    .sort((a, b) => b.lateMinutes - a.lateMinutes || a.name.localeCompare(b.name));

  const records = rows
    .map((r) => {
      const c = tashkentClock(r.clockIn);
      return { r, c, late: lateMinutes(schedules.get(r.employee.counterpartyId) ?? [], c.weekday, c.time) };
    })
    .filter((x) => sp.kech !== "1" || x.late > 0)
    .slice(0, 300);

  const monthOptions = Array.from({ length: 12 }, (_, i) => shiftMonth(current, -i)).map((m) => ({
    value: m === current ? "" : m,
    label: monthLabel(m),
  }));

  return (
    <div>
      <PageHeader title="Davomat" subtitle={`${monthLabel(month)} - ${rows.length} ta yozuv`} />
      <SectionTabs tabs={STAFF_TABS} />
      <ListToolbar
        settings={{ pageKey: "xodimlar-davomad", title: "Davomad" }}
        searchPlaceholder="Xodim ismi..."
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
            {summary.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-ink-soft">
                  Bu oy uchun davomat yozuvlari yo&apos;q
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {records.length > 0 && (
        <div className="panel overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left px-5 py-3">Xodim</th>
                <th className="text-left px-5 py-3">Sana</th>
                <th className="text-left px-5 py-3">Keldi</th>
                <th className="text-left px-5 py-3">Ketdi</th>
                <th className="text-right px-5 py-3">Ishlagan vaqt</th>
                <th className="text-right px-5 py-3">Kechikish</th>
              </tr>
            </thead>
            <tbody>
              {records.map(({ r, c, late }) => (
                <tr key={r.id} className="border-b border-border/50">
                  <td className="px-5 py-2.5 font-semibold">{r.employee.counterparty.name}</td>
                  <td className="px-5 py-2.5 whitespace-nowrap">
                    {fmtDate(c.date)} <span className="text-xs text-ink-soft">{WEEKDAY_SHORT[c.weekday]}</span>
                  </td>
                  <td className="px-5 py-2.5 tabular-nums">{c.time}</td>
                  <td className="px-5 py-2.5 tabular-nums">{r.clockOut ? tashkentClock(r.clockOut).time : "-"}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap">{r.clockOut ? fmtDuration(hoursToMinutes(r.totalHours)) : <span className="chip bg-emerald-100 text-emerald-700">Ishda</span>}</td>
                  <td className="px-5 py-2.5 text-right">
                    {late > 0 ? <span className="chip bg-rose-50 text-rose-700 dark:text-rose-300">{late} daq.</span> : <span className="text-ink-soft">-</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
