import Link from "next/link";
import { fmtMonth } from "@/lib/date-format";
import { notFound } from "next/navigation";
import {
  Briefcase,
  CalendarClock,
  Cake,
  Car,
  Clock,
  ListTodo,
  LogIn,
  Mail,
  MapPin,
  Phone,
  Send,
  StickyNote,
  User,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import { prisma } from "@/lib/prisma";
import StaffSecurity from "@/components/security/staff-security";
import { canManageSecurity } from "@/lib/security/route-helpers";
import { getSession, hasPermission } from "@/lib/auth";
import { tashkentToday, toTashkentParts, transactionNumber } from "@/lib/finance-core";
import { getRoleLabels } from "@/lib/permissions";
import { cn, formatMoney } from "@/lib/utils";
import PageHeader from "@/components/page-header";
import { fmtDate, fmtDateTime } from "@/lib/date-format";
import {
  attendanceSummary,
  fmtDuration,
  hoursToMinutes,
  daysToBirthday,
  parseWorkSchedule,
  summarizeWorkSchedule,
  tashkentClock,
  lateMinutes,
  WEEKDAY_NAME,
  weeklyHours,
  payrollRemaining,
} from "@/lib/staff-core";
import {
  AccountPanel,
  CopyButton,
  EditEmployeeButton,
  EmployeeMoreMenu,
  type EmployeeView,
} from "@/components/staff/employee-actions";
import { AddAttendanceButton, AttendanceRowActions } from "@/components/staff/attendance-admin";
import PaySalaryButton from "../oylik/pay-salary-button";
import { formatPhone } from "@/lib/utils";

export const dynamic = "force-dynamic";

const SALARY_TYPE = { FIXED: "Belgilangan", KPI: "KPI", MIXED: "Aralash" } as const;

function Box({ icon, label, children, action }: { icon: ReactNode; label: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border px-3 py-2.5">
      <div className="flex items-center justify-between gap-2 mb-0.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-soft">
          {icon}
          {label}
        </span>
        {action}
      </div>
      <div className="text-sm font-semibold break-words">{children}</div>
    </div>
  );
}

const notSet = <span className="text-ink-soft font-normal text-[13px]">Kiritilmagan</span>;

/** Ish staji: "2 yil 3 oy" */
function tenure(start: string, today: string): string {
  const [sy, sm] = start.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  const months = (ty - sy) * 12 + (tm - sm);
  if (months < 1) return "1 oydan kam";
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? `${y} yil` : "", m ? `${m} oy` : ""].filter(Boolean).join(" ");
}

export default async function EmployeeProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const id = decodeURIComponent(raw);
  const session = await getSession();
  const emp = await prisma.employee.findUnique({
    where: { counterpartyId: id },
    include: { counterparty: true, user: { include: { customRole: true } } },
  });
  if (!emp || emp.counterparty.deletedAt) notFound();

  const today = tashkentToday();
  const month = today.slice(0, 7);
  const monthStart = new Date(`${month}-01T00:00:00+05:00`);
  const canEdit = hasPermission(session, "employees.write");
  const canAccounts = hasPermission(session, "settings.write");
  const canPayroll = hasPermission(session, "payroll.read");
  const canPay = hasPermission(session, "payroll.write");
  const canTasks = hasPermission(session, "tasks.read");
  const schedule = parseWorkSchedule(emp.workSchedule);

  const [attendance, recentAttendance, payroll, tasks, freeUsers, logins, roleLabel, accounts, history] = await Promise.all([
    prisma.attendance.findMany({ where: { employeeId: id, clockIn: { gte: monthStart } }, select: { clockIn: true, clockOut: true, totalHours: true } }),
    prisma.attendance.findMany({ where: { employeeId: id }, orderBy: { clockIn: "desc" }, take: 7 }),
    canPayroll
      ? prisma.payrollAccrual.findMany({ where: { employeeId: id }, orderBy: [{ period: "desc" }, { createdAt: "desc" }], take: 30 })
      : Promise.resolve([]),
    canTasks && emp.userId
      ? prisma.task.findMany({
          where: { assigneeId: emp.userId, deletedAt: null, status: { isDone: false } },
          orderBy: [{ dueDate: "asc" }, { number: "desc" }],
          take: 6,
          select: { id: true, number: true, title: true, dueDate: true },
        })
      : Promise.resolve([]),
    canAccounts && !emp.userId
      ? prisma.user.findMany({
          where: { employee: null, isActive: true, role: { notIn: ["MIJOZ", "TAMINOTCHI"] } },
          select: { id: true, username: true, name: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
    canAccounts && emp.userId
      ? prisma.session.findMany({ where: { userId: emp.userId }, orderBy: { createdAt: "desc" }, take: 5 })
      : Promise.resolve([]),
    getRoleLabels(),
    canPay ? prisma.account.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, currency: true } }) : Promise.resolve([]),
    // O'chirish mumkinmi: tarix bormi
    Promise.all([
      prisma.payrollAccrual.count({ where: { employeeId: id } }),
      prisma.attendance.count({ where: { employeeId: id } }),
      prisma.order.count({ where: { OR: [{ sellerEmployeeId: id }, { assignedEmployeeId: id }, { deliveryPaidToId: id }] } }),
    ]).then(([a, b, c]) => a + b + c),
  ]);
  const payPayments = payroll.length
    ? await prisma.payment.findMany({
        where: { sourceType: "PAYROLL", sourceId: { in: payroll.map((p) => p.id) }, deletedAt: null },
        select: { id: true, seq: true, sourceId: true, date: true },
      })
    : [];
  const payOf = new Map(payPayments.map((p) => [p.sourceId, p]));
  const thisMonthPayroll = payrollRemaining(emp.baseSalary, emp.salaryCurrency, payroll.filter((p) => p.period === month));

  const att = attendanceSummary(attendance, schedule);
  const c = emp.counterparty;
  const active = c.status !== "inactive";
  const birth = emp.birthDate?.toISOString().slice(0, 10) ?? null;
  const start = emp.startDate?.toISOString().slice(0, 10) ?? null;
  const bdays = birth ? daysToBirthday(birth, today) : null;
  const isSelf = !!session && emp.userId === session.id;

  const view: EmployeeView = {
    id,
    name: c.name,
    phone: c.phone,
    phone2: c.phone2,
    email: c.email,
    telegram: c.telegram,
    address: c.address,
    notes: c.notes,
    position: emp.position,
    carNumber: emp.carNumber,
    baseSalary: emp.baseSalary,
    salaryCurrency: emp.salaryCurrency,
    salaryType: emp.salaryType,
    kpiPercentage: emp.kpiPercentage,
    startDate: start,
    birthDate: birth,
    workSchedule: schedule,
    active,
  };

  return (
    <div>
      <PageHeader
        title={c.name}
        subtitle={[...new Set([emp.position, emp.user ? (emp.user.customRole?.label ?? roleLabel[emp.user.role].replace(" (eski)", "")) : null].filter(Boolean))].join(" · ") || "Xodim"}
        back="/xodimlar"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "chip",
                active ? "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30" : "bg-slate-100 text-slate-700 dark:text-slate-300"
              )}
            >
              {active ? "Ishlayapti" : "Ishdan ketgan"}
            </span>
            {canPay && active && (
              <PaySalaryButton
                employees={[{ id, name: c.name, position: emp.position, salaryCurrency: emp.salaryCurrency }]}
                accounts={accounts}
                variant="soft"
                label="To'lash"
                prefill={{ employeeId: id, period: month, amount: thisMonthPayroll.remaining > 0 ? thisMonthPayroll.remaining : undefined }}
              />
            )}
            {canEdit && <EditEmployeeButton employee={view} />}
            {canEdit && <EmployeeMoreMenu id={id} name={c.name} active={active} isSelf={isSelf} hasHistory={history > 0 || !!emp.userId} />}
          </div>
        }
      />

      <div className="grid lg:grid-cols-3 gap-4 items-start">
        <section className="panel p-5 space-y-2">
          <h2 className="font-bold flex items-center gap-2 mb-1">
            <User size={17} className="text-primary" /> Shaxsiy ma&apos;lumotlar
          </h2>
          <Box icon={<Phone size={12} />} label="Telefon" action={c.phone && <CopyButton value={c.phone} label="Telefonni nusxalash" />}>
            {c.phone ? (
              <a href={`tel:${c.phone.replace(/[\s()-]/g, "")}`} className="hover:text-primary hover:underline">
                {formatPhone(c.phone)}
              </a>
            ) : (
              notSet
            )}
            {c.phone2 && <span className="block text-xs text-ink-soft font-normal">{formatPhone(c.phone2)}</span>}
          </Box>
          <Box icon={<Send size={12} />} label="Telegram">
            {c.telegram ? (
              <a href={`https://t.me/${c.telegram.replace(/^@/, "")}`} target="_blank" rel="noopener noreferrer" className="text-sky-700 dark:text-sky-400 hover:underline">
                @{c.telegram.replace(/^@/, "")}
              </a>
            ) : (
              notSet
            )}
          </Box>
          <Box icon={<Cake size={12} />} label="Tug'ilgan sana">
            {birth ? (
              <>
                {fmtDate(birth)}
                {bdays !== null && bdays <= 30 && (
                  <span className={cn("ml-2 chip", bdays === 0 ? "bg-blue-50 text-blue-700" : "bg-gray-100 dark:bg-white/5 text-ink-soft")}>
                    {bdays === 0 ? "Bugun tug'ilgan kuni!" : `${bdays} kundan keyin`}
                  </span>
                )}
              </>
            ) : (
              notSet
            )}
          </Box>
          <Box icon={<MapPin size={12} />} label="Yashash manzili">
            {c.address ?? notSet}
          </Box>
          <Box icon={<Mail size={12} />} label="Email" action={c.email && <CopyButton value={c.email} label="Emailni nusxalash" />}>
            {c.email ?? notSet}
          </Box>
        </section>

        <section className="panel p-5 space-y-2">
          <h2 className="font-bold flex items-center gap-2 mb-1">
            <Briefcase size={17} className="text-primary" /> Ish ma&apos;lumotlari
          </h2>
          <Box icon={<Briefcase size={12} />} label="Lavozimi">
            {emp.position ?? notSet}
          </Box>
          <Box icon={<CalendarClock size={12} />} label="Ishga kirgan">
            {start ? (
              <>
                {fmtDate(start)} <span className="text-xs text-ink-soft font-normal">({tenure(start, today)})</span>
              </>
            ) : (
              notSet
            )}
          </Box>
          {canPayroll && (
            <Box icon={<Wallet size={12} />} label="Oylik">
              {formatMoney(emp.baseSalary, emp.salaryCurrency)}{" "}
              <span className="text-xs text-ink-soft font-normal">
                {SALARY_TYPE[emp.salaryType]}
                {emp.salaryType !== "FIXED" && ` ${emp.kpiPercentage}%`}
              </span>
            </Box>
          )}
          <Box icon={<Clock size={12} />} label="Ish kunlari va soatlari">
            {schedule.length === 0 ? (
              notSet
            ) : (
              <>
                {summarizeWorkSchedule(schedule).map((l) => (
                  <span key={l} className="block">
                    {l}
                  </span>
                ))}
                <span className="text-xs text-ink-soft font-normal">Haftasiga {weeklyHours(schedule)} soat</span>
              </>
            )}
          </Box>
          {emp.carNumber && (
            <Box icon={<Car size={12} />} label="Mashina raqami">
              {emp.carNumber}
            </Box>
          )}
          {c.notes && (
            <Box icon={<StickyNote size={12} />} label="Izoh">
              <span className="font-normal whitespace-pre-wrap">{c.notes}</span>
            </Box>
          )}
        </section>

        <section className="panel p-5">
          <h2 className="font-bold flex items-center gap-2 mb-3">
            <LogIn size={17} className="text-primary" /> Tizimga kirish
          </h2>
          <AccountPanel
            employeeId={id}
            employeeName={c.name}
            canManage={canAccounts}
            isSelf={isSelf}
            freeUsers={freeUsers}
            employeeActive={active}
            roleLabels={roleLabel}
            account={
              emp.user
                ? {
                    id: emp.user.id,
                    username: emp.user.username,
                    role: emp.user.role,
                    roleText: emp.user.customRole?.label ?? roleLabel[emp.user.role].replace(" (eski)", ""),
                    isActive: emp.user.isActive,
                    mustChangePassword: emp.user.mustChangePassword,
                    lastLoginAt: emp.user.lastLoginAt?.toISOString() ?? null,
                  }
                : null
            }
          />
          {emp.user && (
            <p className="text-xs text-ink-soft mt-3">
              Oxirgi kirish: {emp.user.lastLoginAt ? fmtDateTime(emp.user.lastLoginAt.toISOString()) : "hali kirmagan"}
            </p>
          )}
          {logins.length > 0 && (
            <ul className="mt-2 space-y-1">
              {logins.map((s) => (
                <li key={s.id} className="text-[11px] text-ink-soft flex items-center gap-1.5" title={s.userAgent ?? ""}>
                  <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", s.revokedAt ? "bg-slate-400" : "bg-emerald-500")} />
                  {fmtDateTime(s.createdAt.toISOString())}
                  {s.ip && <span className="font-mono">{s.ip}</span>}
                  <span className="truncate">{deviceName(s.userAgent)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {emp.user && canManageSecurity(session) && <StaffSecurity userId={emp.user.id} name={c.name} />}

        <section className="panel p-5 lg:col-span-2">
          <div className="flex items-center gap-2 mb-3">
            <Clock size={17} className="text-primary" />
            <h2 className="font-bold">Davomat - so&apos;nggi yozuvlar</h2>
            <span className="ml-auto flex items-center gap-3">
              {canEdit && <AddAttendanceButton compact today={today} employeeId={id} employeeName={c.name} />}
              <Link href={`/xodimlar/davomat?q=${encodeURIComponent(c.name)}`} className="text-xs text-primary hover:underline">
                Barchasi
              </Link>
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="rounded-xl border border-border px-3 py-2">
              <div className="text-[11px] text-ink-soft">Kelgan kunlar</div>
              <div className="text-xl font-bold">{att.days}</div>
            </div>
            <div className="rounded-xl border border-border px-3 py-2">
              <div className="text-[11px] text-ink-soft">Ishlagan vaqt</div>
              <div className="text-xl font-bold">{fmtDuration(att.minutes)}</div>
            </div>
            <div className="rounded-xl border border-border px-3 py-2">
              <div className="text-[11px] text-ink-soft">Kechikkan</div>
              <div className={cn("text-xl font-bold", att.lateDays > 0 && "text-danger")}>
                {schedule.length === 0 ? "-" : `${att.lateDays} kun`}
              </div>
              {att.lateMinutes > 0 && <div className="text-[11px] text-ink-soft">jami {att.lateMinutes} daqiqa</div>}
            </div>
          </div>
          {recentAttendance.length === 0 ? (
            <p className="text-sm text-ink-soft">Davomat yozuvlari yo&apos;q</p>
          ) : (
            <table className="w-full text-[13px]">
              <tbody>
                {recentAttendance.map((a) => {
                  const inC = tashkentClock(a.clockIn);
                  const late = lateMinutes(schedule, inC.weekday, inC.time);
                  return (
                    <tr key={a.id} className="border-t border-border/60">
                      <td className="py-1.5">
                        {fmtDate(inC.date)} <span className="text-xs text-ink-soft">{WEEKDAY_NAME[inC.weekday]}</span>
                      </td>
                      <td className="py-1.5 tabular-nums">
                        {inC.time} - {a.clockOut ? tashkentClock(a.clockOut).time : "…"}
                      </td>
                      <td className="py-1.5 text-right">
                        {late > 0 && <span className="chip bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30 mr-2">{late} daq. kech</span>}
                        <span className="tabular-nums">{a.clockOut ? fmtDuration(hoursToMinutes(a.totalHours)) : "ishda"}</span>
                      </td>
                      {canEdit && (
                        <td className="py-1.5 pl-2 w-20">
                          <AttendanceRowActions
                            today={today}
                            draft={{ id: a.id, employeeId: id, employeeName: c.name, date: inC.date, clockIn: inC.time, clockOut: a.clockOut ? tashkentClock(a.clockOut).time : null }}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <div className="space-y-4">
          {canPayroll && (
            <section className="panel p-5">
              <div className="flex items-center gap-2 mb-3">
                <Wallet size={17} className="text-primary" />
                <h2 className="font-bold">Oyliklar</h2>
                <Link href={`/xodimlar/oylik?xodim=${encodeURIComponent(id)}`} className="ml-auto text-xs text-primary hover:underline">
                  Barchasi
                </Link>
              </div>
              <div className="rounded-xl border border-border px-3 py-2.5 mb-3 text-[13px] space-y-1">
                <div className="text-[11px] font-medium text-ink-soft">{fmtMonth(month)}</div>
                <div className="flex justify-between">
                  <span className="text-ink-soft">Oylik</span>
                  <span className="font-semibold tabular-nums">{emp.baseSalary > 0 ? formatMoney(emp.baseSalary, emp.salaryCurrency) : "belgilanmagan"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-soft">To&apos;langan</span>
                  <span className="font-semibold text-success tabular-nums">{formatMoney(thisMonthPayroll.paid, emp.salaryCurrency)}</span>
                </div>
                {emp.baseSalary > 0 && (
                  <div className="flex justify-between pt-1 border-t border-border">
                    <span className="font-bold">Qoldiq</span>
                    <span className={cn("font-bold tabular-nums", thisMonthPayroll.remaining > 0 ? "text-danger" : "text-success")}>
                      {thisMonthPayroll.remaining > 0 ? formatMoney(thisMonthPayroll.remaining, emp.salaryCurrency) : "To'liq to'langan"}
                    </span>
                  </div>
                )}
              </div>
              {payroll.length === 0 ? (
                <p className="text-sm text-ink-soft">Hali to&apos;lanmagan</p>
              ) : (
                <ul className="space-y-1">
                  {payroll.slice(0, 8).map((p) => {
                    const pay = payOf.get(p.id);
                    const href = pay ? `/moliya/tranzaksiyalar?q=${transactionNumber(pay.seq)}&open=${pay.id}` : `/xodimlar/oylik?xodim=${encodeURIComponent(id)}&oy=${p.period}`;
                    return (
                      <li key={p.id}>
                        <Link href={href} className="flex items-center justify-between gap-2 text-sm rounded-lg px-1.5 py-1 hover:bg-panel-2">
                          <span className="text-ink-soft">
                            {fmtMonth(p.period)}
                            <span className="block text-[11px]">{fmtDate(toTashkentParts(pay?.date ?? p.createdAt).date)}{p.note ? ` - ${p.note}` : ""}</span>
                          </span>
                          <span className="font-semibold whitespace-nowrap tabular-nums">{formatMoney(p.amount, p.currency)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
          {canTasks && emp.userId && (
            <section className="panel p-5">
              <div className="flex items-center gap-2 mb-3">
                <ListTodo size={17} className="text-primary" />
                <h2 className="font-bold">Ochiq vazifalari</h2>
              </div>
              {tasks.length === 0 ? (
                <p className="text-sm text-ink-soft">Ochiq vazifa yo&apos;q</p>
              ) : (
                <ul className="space-y-1.5">
                  {tasks.map((t) => {
                    const due = t.dueDate?.toISOString().slice(0, 10) ?? null;
                    return (
                      <li key={t.id}>
                        <Link href={`/vazifalar?task=${t.id}`} className="flex items-center gap-2 text-sm hover:text-primary">
                          <span className="text-xs text-ink-soft font-mono">#{t.number}</span>
                          <span className="truncate flex-1">{t.title}</span>
                          {due && <span className={cn("text-xs whitespace-nowrap", due < today ? "text-danger font-semibold" : "text-ink-soft")}>{fmtDate(due)}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function deviceName(ua: string | null): string {
  if (!ua) return "";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return [br, os].filter(Boolean).join(", ");
}
