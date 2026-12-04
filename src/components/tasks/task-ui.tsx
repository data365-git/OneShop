"use client";

import { useSyncExternalStore } from "react";
import { fmtDate, fmtDateTime } from "@/lib/date-format";
import { Bug, CalendarDays, MessageSquare, ListChecks, ShoppingCart, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { COLOR_DOT } from "@/components/finance/colors";
import { PRIORITY_LABEL, dueState, type TaskPriority } from "@/lib/tasks-core";
import type { TaskStatusView, TaskView } from "@/lib/tasks";

export type { TaskStatusView, TaskView };

/** Holat rangi: och fon + to'q matn (yorug' va qorong'i rejimda o'qiladi) */
export const STATUS_TONE: Record<string, string> = {
  slate: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  teal: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  sky: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  indigo: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  pink: "bg-pink-500/15 text-pink-700 dark:text-pink-300",
  rose: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  orange: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  amber: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
};

/** Doska ustunining tepa chizig'i (holat rangida) */
export const COLUMN_ACCENT: Record<string, string> = {
  slate: "border-t-slate-400",
  emerald: "border-t-emerald-500",
  teal: "border-t-teal-500",
  sky: "border-t-sky-500",
  indigo: "border-t-indigo-500",
  violet: "border-t-violet-500",
  pink: "border-t-pink-500",
  rose: "border-t-rose-500",
  orange: "border-t-orange-500",
  amber: "border-t-amber-500",
};

export const COLOR_LABEL: Record<string, string> = {
  slate: "Kulrang",
  emerald: "Yashil",
  teal: "Feruza",
  sky: "Havorang",
  indigo: "Ko'k",
  violet: "Binafsha",
  pink: "Pushti",
  rose: "Qizg'ish",
  orange: "To'q sariq",
  amber: "Sariq",
};

export function StatusDot({ color, className }: { color: string; className?: string }) {
  return <span className={cn("inline-block w-2.5 h-2.5 rounded-full shrink-0", COLOR_DOT[color] ?? COLOR_DOT.slate, className)} />;
}

export function StatusChip({ status }: { status: TaskStatusView | undefined }) {
  if (!status) return null;
  return (
    <span className={cn("inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap", STATUS_TONE[status.color] ?? STATUS_TONE.slate)}>
      <StatusDot color={status.color} className="w-1.5 h-1.5" />
      {status.name}
    </span>
  );
}

const PRIORITY_TONE: Record<TaskPriority, string> = {
  urgent: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  high: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  normal: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  low: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
};

export function PriorityBadge({ priority }: { priority: TaskPriority | null }) {
  if (!priority) return null;
  return (
    <span className={cn("px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide whitespace-nowrap", PRIORITY_TONE[priority])}>
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

export function BugBadge() {
  return (
    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-danger text-white">
      <Bug size={10} /> XATO
    </span>
  );
}

/** `YYYY-MM-DD` -> `DD.MM.YYYY` */

const DUE_TONE = {
  overdue: "text-danger font-semibold",
  today: "text-orange-600 dark:text-orange-400 font-semibold",
  soon: "text-amber-700 dark:text-amber-400",
  later: "text-ink-soft",
};

export function DueText({ due, today, done }: { due: string | null; today: string; done: boolean }) {
  if (!due) return null;
  const state = dueState(due, today, done);
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs whitespace-nowrap", state ? DUE_TONE[state] : "text-ink-soft line-through")}>
      <CalendarDays size={12} />
      {state === "today" ? "Bugun" : fmtDate(due)}
    </span>
  );
}

/** Kartadagi qo'shimcha belgilar: kichik vazifalar, izohlar, bog'lanish, mas'ul */
export function TaskMeta({
  task,
  show,
}: {
  task: TaskView;
  show: { assignee?: boolean; subtasks?: boolean; comments?: boolean; link?: boolean };
}) {
  return (
    <>
      {show.subtasks !== false && task.subtaskTotal > 0 && (
        <span className={cn("inline-flex items-center gap-1 text-xs", task.subtaskDone === task.subtaskTotal ? "text-success" : "text-ink-soft")}>
          <ListChecks size={12} /> {task.subtaskDone}/{task.subtaskTotal}
        </span>
      )}
      {show.comments !== false && task.commentCount > 0 && (
        <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
          <MessageSquare size={12} /> {task.commentCount}
        </span>
      )}
      {show.link !== false && task.order && (
        <span className="inline-flex items-center gap-1 text-xs text-primary whitespace-nowrap">
          <ShoppingCart size={12} /> {task.order.orderNumber}
        </span>
      )}
      {show.link !== false && task.counterparty && (
        <span className="inline-flex items-center gap-1 text-xs text-primary max-w-[160px] truncate">
          <User size={12} className="shrink-0" /> {task.counterparty.name}
        </span>
      )}
    </>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      title={name}
      className={cn("w-6 h-6 rounded-full bg-accent-soft text-primary grid place-items-center text-[11px] font-bold shrink-0", className)}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

// ── Brauzerda saqlanadigan sozlama (ko'rinish, karta maydonlari) ──

const PREF_EVENT = "tasks-pref";

function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * localStorage'dagi sozlama. Serverda va birinchi chizishda - standart
 * qiymat (gidratsiya mos kelishi uchun), keyin saqlangani.
 */
export function useLocalPref<T>(key: string, fallback: T): [T, (v: T) => void] {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener(PREF_EVENT, cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener(PREF_EVENT, cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null
  );
  const value = raw === null ? fallback : (readPref(key, fallback) as T);
  const set = (v: T) => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      // saqlab bo'lmasa - faqat shu safar
    }
    window.dispatchEvent(new Event(PREF_EVENT));
  };
  return [value, set];
}

/** Tanlov tugmasi (filtr, ustuvorlik) */
export function Pill({
  active,
  danger,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition whitespace-nowrap",
        active
          ? danger
            ? "bg-danger text-white border-danger"
            : "bg-primary text-white border-primary"
          : "bg-panel border-border text-ink-soft hover:text-ink hover:border-primary/40",
        "disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:text-ink-soft disabled:hover:border-border",
        className
      )}
    />
  );
}

// ── Doska kartasi maydonlari ──

export interface CardFields {
  assignee: boolean;
  due: boolean;
  priority: boolean;
  department: boolean;
  subtasks: boolean;
  comments: boolean;
  link: boolean;
}

export const DEFAULT_CARD_FIELDS: CardFields = {
  assignee: true,
  due: true,
  priority: true,
  department: true,
  subtasks: true,
  comments: true,
  link: true,
};

export const CARD_FIELD_LABEL: Record<keyof CardFields, string> = {
  assignee: "Mas'ul",
  due: "Muddat",
  priority: "Ustuvorlik",
  department: "Bo'lim",
  subtasks: "Kichik vazifalar",
  comments: "Izohlar",
  link: "Buyurtma / mijoz",
};


export { fmtDate, fmtDateTime };
