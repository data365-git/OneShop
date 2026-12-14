"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRightLeft, Check, ChevronDown, ChevronLeft, ChevronRight, MoreVertical, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEPARTMENT_LABEL, MONTH_NAMES, monthGrid, shiftMonth } from "@/lib/tasks-core";
import { useAnchoredMenu } from "@/components/use-anchored-menu";
import { StatusColumnMenu, type StatusActions } from "./board-controls";
import { statusesForDept } from "./task-form";
import { Avatar, BugBadge, DueText, PriorityBadge, StatusDot, COLUMN_ACCENT, TaskMeta, type CardFields, type TaskStatusView, type TaskView } from "./task-ui";

/** Bir bosishda "bajarildi" / "qayta ochish" */
function DoneCheck({ task, done, onToggle, className }: { task: TaskView; done: boolean; onToggle: (t: TaskView) => void; className?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `#${task.number} ni qayta ochish` : `#${task.number} ni bajarildi deb belgilash`}
      title={done ? "Qayta ochish" : "Bajarildi"}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(task);
      }}
      className={cn("size-8 grid place-items-center shrink-0 rounded-full group/check", className)}
    >
      <span
        className={cn(
          "size-5 rounded-full border-2 grid place-items-center transition-colors",
          done ? "bg-success border-success text-white" : "border-border text-transparent group-hover/check:border-success group-hover/check:text-success"
        )}
      >
        <Check size={12} strokeWidth={3} aria-hidden />
      </span>
    </button>
  );
}

/** Klaviatura va telefon uchun: kartani boshqa ustunga ko'chirish menyusi */
function CardMoveMenu({
  task,
  statuses,
  onMove,
  labeled = false,
}: {
  task: TaskView;
  statuses: TaskStatusView[];
  onMove: (taskId: string, statusId: string) => void;
  /** Telefonda: matnli, ko'rinib turadigan "Ko'chirish" tugmasi (sudrab tashlash ishlamaydi) */
  labeled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useAnchoredMenu(open, btnRef, menuRef, [statuses.length]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey, true);
    // Birinchi bandga fokus
    menuRef.current?.querySelector<HTMLElement>("button")?.focus();
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const options = statusesForDept(statuses, task.department).filter((s) => s.id !== task.statusId);
  if (options.length === 0) return null;
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`#${task.number} ni boshqa ustunga ko'chirish`}
        title="Ko'chirish"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={
          labeled
            ? "h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-border text-[13px] font-semibold text-ink-soft hover:text-ink hover:bg-panel-2 shrink-0"
            : "size-8 -mr-1.5 grid place-items-center rounded-lg text-ink-soft hover:text-ink hover:bg-panel-2 shrink-0"
        }
      >
        {labeled ? (
          <>
            <ArrowRightLeft size={14} aria-hidden /> Ko&apos;chirish
          </>
        ) : (
          <MoreVertical size={15} aria-hidden />
        )}
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Ko'chirish"
          style={{ position: "fixed", visibility: "hidden" }}
          onClick={(e) => e.stopPropagation()}
          className="z-50 min-w-44 overflow-y-auto rounded-xl border border-border bg-panel shadow-pop p-1"
        >
          <p className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-ink-soft">Ko&apos;chirish</p>
          {options.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onMove(task.id, s.id);
              }}
              className="w-full flex items-center gap-2 text-left text-[13px] rounded-lg px-2.5 py-2 min-h-8 hover:bg-panel-2"
            >
              <StatusDot color={s.color} />
              <span className="truncate">{s.name}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// ── Ro'yxat ────────────────────────────────────────────────────

export function ListView({
  tasks,
  statuses,
  today,
  onOpen,
  onAdd,
  onToggleDone,
  canWrite,
}: {
  tasks: TaskView[];
  statuses: TaskStatusView[];
  today: string;
  onOpen: (id: string) => void;
  onAdd: (statusId: string) => void;
  onToggleDone: (t: TaskView) => void;
  canWrite: boolean;
}) {
  // Bajarilganlar standart holatda yig'ilgan
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const groups = statuses
    .map((s) => ({ status: s, items: tasks.filter((t) => t.statusId === s.id) }))
    .filter((g) => g.items.length > 0 || !g.status.isDone);
  if (tasks.length === 0) {
    return (
      <div className="panel p-10 text-center">
        <p className="text-sm text-ink-soft">Vazifa topilmadi</p>
        {canWrite && (
          <button type="button" onClick={() => onAdd("")} className="btn-primary mt-3 inline-flex items-center gap-1.5 text-sm">
            <Plus size={15} aria-hidden /> Vazifa qo&apos;shish
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {groups.map(({ status, items }) => {
        const collapsed = toggled[status.id] ?? status.isDone;
        return (
          <section key={status.id} className="panel overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-gray-50/60 dark:bg-white/[0.02]">
              <button
                type="button"
                aria-expanded={!collapsed}
                onClick={() => setToggled((p) => ({ ...p, [status.id]: !collapsed }))}
                className="flex items-center gap-2 text-sm font-bold min-h-8"
              >
                <ChevronDown size={16} className={cn("transition", collapsed && "-rotate-90")} />
                <StatusDot color={status.color} />
                {status.name}
                <span className="text-ink-soft font-medium">{items.length}</span>
              </button>
              {status.department && <span className="text-[11px] text-ink-soft">({DEPARTMENT_LABEL[status.department]})</span>}
              {canWrite && (
                <button type="button" onClick={() => onAdd(status.id)} className="ml-auto size-8 grid place-items-center rounded-lg text-ink-soft hover:text-primary hover:bg-primary/10" aria-label={`${status.name}: vazifa qo'shish`}>
                  <Plus size={16} aria-hidden />
                </button>
              )}
            </div>
            {!collapsed && (
              <ul className="divide-y divide-border">
                {items.length === 0 && <li className="px-4 py-3 text-xs text-ink-soft">Bo&apos;sh</li>}
                {items.map((t) => (
                  <li key={t.id} className="flex items-center hover:bg-gray-50 dark:hover:bg-white/[0.03]">
                    {canWrite && <DoneCheck task={t} done={status.isDone} onToggle={onToggleDone} className="ml-2" />}
                    <button type="button" onClick={() => onOpen(t.id)} className={cn("flex-1 min-w-0 text-left py-2.5 pr-4 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3", canWrite ? "pl-1" : "pl-4")}>
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="text-xs text-ink-soft font-mono shrink-0">#{t.number}</span>
                        {t.isBug && <BugBadge />}
                        <span className={cn("text-sm font-medium truncate", status.isDone && "line-through text-ink-soft")}>{t.title}</span>
                        <PriorityBadge priority={t.priority} />
                      </div>
                      <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap sm:justify-end">
                        <TaskMeta task={t} show={{}} />
                        <span className="text-xs text-ink-soft whitespace-nowrap hidden md:inline">{DEPARTMENT_LABEL[t.department]}</span>
                        <DueText due={t.dueDate} today={today} done={status.isDone} />
                        {t.assignee ? <Avatar name={t.assignee.name} /> : <span className="w-6 h-6 rounded-full border border-dashed border-border shrink-0" title="Mas'ul yo'q" />}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ── Doska ──────────────────────────────────────────────────────

export function BoardView({
  tasks,
  statuses,
  today,
  fields,
  onOpen,
  onMove,
  onAdd,
  onToggleDone,
  canWrite,
  canManageStatus,
  statusActions,
}: {
  tasks: TaskView[];
  statuses: TaskStatusView[];
  today: string;
  fields: CardFields;
  onOpen: (id: string) => void;
  onMove: (taskId: string, statusId: string) => void;
  onAdd: (statusId: string) => void;
  onToggleDone: (t: TaskView) => void;
  canWrite: boolean;
  canManageStatus: (s: TaskStatusView) => boolean;
  statusActions: StatusActions;
}) {
  const allStatuses = statuses;
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="flex gap-3 overflow-x-auto pb-4 -mx-4 px-4 md:mx-0 md:px-0 snap-x">
      {statuses.map((s, i) => {
        const items = tasks.filter((t) => t.statusId === s.id);
        return (
          <section
            key={s.id}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              setOver(s.id);
            }}
            onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData("text/task") || dragging;
              setOver(null);
              setDragging(null);
              if (id) onMove(id, s.id);
            }}
            className={cn(
              "w-[280px] shrink-0 snap-start rounded-2xl border border-border border-t-[3px] bg-panel/55 dark:bg-white/[0.035] shadow-[0_1px_2px_rgb(var(--c-shadow)/0.06)] flex flex-col max-h-[calc(100vh-260px)] min-h-72 transition",
              COLUMN_ACCENT[s.color] ?? COLUMN_ACCENT.slate,
              over === s.id && "!border-primary/60 bg-primary/5 ring-2 ring-primary/15"
            )}
          >
            <div className="flex items-center gap-2 px-3 pt-2.5 pb-2.5 mb-2 border-b border-border">
              <StatusDot color={s.color} />
              <h3 className="text-sm font-bold truncate">{s.name}</h3>
              <span className="min-w-5 h-5 px-1.5 grid place-items-center rounded-full bg-gray-100 text-[11px] font-semibold text-ink-soft tabular-nums">{items.length}</span>
              {s.department && <span className="text-[10px] text-ink-soft truncate">· {DEPARTMENT_LABEL[s.department]}</span>}
              <div className="ml-auto flex items-center">
                {canWrite && (
                  <button type="button" onClick={() => onAdd(s.id)} className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-primary hover:bg-panel" aria-label={`${s.name}: vazifa qo'shish`}>
                    <Plus size={15} aria-hidden />
                  </button>
                )}
                {canManageStatus(s) && (
                  <StatusColumnMenu status={s} first={i === 0} last={i === statuses.length - 1} count={items.length} actions={statusActions} />
                )}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-2">
              {items.map((t) => (
                <article
                  key={t.id}
                  tabIndex={0}
                  aria-label={`#${t.number} ${t.title}`}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      onOpen(t.id);
                    }
                  }}
                  draggable={canWrite}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/task", t.id);
                    e.dataTransfer.effectAllowed = "move";
                    setDragging(t.id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  onClick={() => onOpen(t.id)}
                  className={cn(
                    "rounded-xl bg-panel border border-border p-3 cursor-pointer shadow-[0_1px_3px_rgb(var(--c-shadow)/0.08)] hover:border-primary/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary transition space-y-2",
                    dragging === t.id && "opacity-40"
                  )}
                >
                  <div className="flex items-start gap-1.5">
                    {canWrite && <DoneCheck task={t} done={s.isDone} onToggle={onToggleDone} className="-ml-1.5 -mt-1.5" />}
                    <span className="text-[11px] text-ink-soft font-mono mt-0.5">#{t.number}</span>
                    <p className={cn("text-sm font-medium leading-snug flex-1 break-words", s.isDone && "line-through text-ink-soft")}>{t.title}</p>
                    {canWrite && (
                      <span className="pointer-coarse:hidden shrink-0">
                        <CardMoveMenu task={t} statuses={allStatuses} onMove={onMove} />
                      </span>
                    )}
                  </div>
                  {(t.isBug || (fields.priority && t.priority) || fields.department) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {t.isBug && <BugBadge />}
                      {fields.priority && <PriorityBadge priority={t.priority} />}
                      {fields.department && <span className="text-[11px] text-ink-soft">{DEPARTMENT_LABEL[t.department]}</span>}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <TaskMeta task={t} show={{ subtasks: fields.subtasks, comments: fields.comments, link: fields.link }} />
                    {fields.due && <DueText due={t.dueDate} today={today} done={s.isDone} />}
                    {fields.assignee && t.assignee && <Avatar name={t.assignee.name} className="ml-auto" />}
                  </div>
                  {canWrite && (
                    <div className="hidden pointer-coarse:block">
                      <CardMoveMenu task={t} statuses={allStatuses} onMove={onMove} labeled />
                    </div>
                  )}
                </article>
              ))}
              {items.length === 0 && <p className="text-xs text-ink-soft text-center py-6 rounded-xl border border-dashed border-border">{canWrite ? "Bu yerga sudrab tashlang" : "Vazifa yo'q"}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ── Kalendar ───────────────────────────────────────────────────

const WEEKDAYS = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];

export function CalendarView({
  tasks,
  statuses,
  today,
  month,
  onMonth,
  onOpen,
  onAddOnDay,
  canWrite,
}: {
  tasks: TaskView[];
  statuses: TaskStatusView[];
  today: string;
  month: string;
  onMonth: (m: string) => void;
  onOpen: (id: string) => void;
  onAddOnDay: (day: string) => void;
  canWrite: boolean;
}) {
  const grid = monthGrid(month);
  const byDay = new Map<string, TaskView[]>();
  for (const t of tasks) {
    if (!t.dueDate) continue;
    const list = byDay.get(t.dueDate) ?? [];
    list.push(t);
    byDay.set(t.dueDate, list);
  }
  const statusOf = (id: string) => statuses.find((s) => s.id === id);
  const noDue = tasks.filter((t) => !t.dueDate && !statusOf(t.statusId)?.isDone).length;
  const [y, m] = month.split("-").map(Number);
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <div className="panel p-3 sm:p-4">
      <div className="flex items-center gap-2 mb-3">
        <button onClick={() => onMonth(shiftMonth(month, -1))} className="btn-soft !px-2" aria-label="Oldingi oy">
          <ChevronLeft size={16} />
        </button>
        <h2 className="text-base font-bold min-w-36 text-center">
          {MONTH_NAMES[m - 1]} {y}
        </h2>
        <button onClick={() => onMonth(shiftMonth(month, 1))} className="btn-soft !px-2" aria-label="Keyingi oy">
          <ChevronRight size={16} />
        </button>
        <button onClick={() => onMonth(today.slice(0, 7))} className="btn-soft text-xs">
          Bugun
        </button>
        {noDue > 0 && <span className="ml-auto text-xs text-ink-soft">Muddatsiz ochiq vazifalar: {noDue}</span>}
      </div>
      <div className="overflow-x-auto">
        <div className="grid grid-cols-7 min-w-[700px] border-l border-t border-border rounded-xl overflow-hidden">
          {WEEKDAYS.map((d) => (
            <div key={d} className="px-2 py-1.5 text-xs font-semibold text-ink-soft border-r border-b border-border bg-gray-50/60 dark:bg-white/[0.02]">
              {d}
            </div>
          ))}
          {grid.flat().map((d) => {
            const items = byDay.get(d) ?? [];
            const inMonth = d.slice(0, 7) === month;
            return (
              <div
                key={d}
                className={cn("group min-h-28 border-r border-b border-border p-1.5 flex flex-col gap-1", !inMonth && "bg-gray-50/50 dark:bg-white/[0.015]")}
              >
                <div className="flex items-center">
                  <span
                    className={cn(
                      "text-xs w-6 h-6 grid place-items-center rounded-full",
                      d === today ? "bg-primary text-white font-bold" : inMonth ? "text-ink" : "text-ink-soft/60"
                    )}
                  >
                    {Number(d.slice(8))}
                  </span>
                  {canWrite && (
                    <button
                      onClick={() => onAddOnDay(d)}
                      className="ml-auto size-6 grid place-items-center rounded text-ink-soft hover:text-primary opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-60"
                      aria-label={`${d} kuniga vazifa`}
                    >
                      <Plus size={14} />
                    </button>
                  )}
                </div>
                {(expanded === d ? items : items.slice(0, 4)).map((t) => {
                  const st = statusOf(t.statusId);
                  const overdue = !st?.isDone && d < today;
                  return (
                    <button
                      key={t.id}
                      onClick={() => onOpen(t.id)}
                      title={`#${t.number} ${t.title}`}
                      className={cn(
                        "flex items-center gap-1 text-left text-[11px] leading-tight rounded-md px-1.5 py-1 bg-panel border hover:border-primary/40",
                        overdue ? "border-danger/50 text-danger" : "border-border",
                        st?.isDone && "line-through text-ink-soft"
                      )}
                    >
                      <StatusDot color={st?.color ?? "slate"} className="w-1.5 h-1.5" />
                      <span className="truncate">{t.title}</span>
                    </button>
                  );
                })}
                {items.length > 4 && (
                  <button
                    type="button"
                    aria-expanded={expanded === d}
                    onClick={() => setExpanded(expanded === d ? null : d)}
                    className="text-left text-[11px] font-semibold text-primary hover:underline px-1 min-h-6"
                  >
                    {expanded === d ? "Kamroq ko'rsatish" : `+${items.length - 4} ta yana`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

