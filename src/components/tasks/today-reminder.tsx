"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIORITY_LABEL, type TaskPriority } from "@/lib/tasks-core";
import type { TodayTask } from "@/lib/tasks";
import { fmtDate } from "./task-ui";

/** Oyna soatiga bir marta chiqadi (har sahifada emas) */
export const TODAY_TASKS_EVERY_MS = 60 * 60 * 1000;
const SHOWN_KEY = "tasks.todayShownAt";

function dueForShow(): boolean {
  try {
    const last = Number(localStorage.getItem(SHOWN_KEY) ?? "0") || 0;
    return Date.now() - last >= TODAY_TASKS_EVERY_MS;
  } catch {
    return false;
  }
}

function markShown() {
  try {
    localStorage.setItem(SHOWN_KEY, String(Date.now()));
  } catch {
    // saqlab bo'lmasa - oyna ko'rsatilmaydi (har sahifada chiqib bezor qilmasin)
  }
}

// Eslatma kassa va vazifalar sahifasida chiqmaydi
const quiet = (path: string) => path.startsWith("/vazifalar") || path.startsWith("/pos");

/**
 * "Bugungi vazifalaringiz": menga berilgan, bajarilmagan va muddati bugun
 * yoki o'tgan vazifalar. 10 daqiqada yangilanadi, soatiga bir marta
 * ko'rsatiladi. Ishni to'xtatmaydigan kichik bildirishnoma (fokusni olmaydi).
 */
export default function TodayTasksReminder() {
  const [tasks, setTasks] = useState<TodayTask[]>([]);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch("/api/vazifalar/today")
        .then((r) => r.json())
        .then((j) => {
          if (cancelled || !j.ok) return;
          const list = j.data.tasks as TodayTask[];
          setTasks(list);
          if (list.length > 0 && dueForShow() && !quiet(window.location.pathname)) {
            markShown();
            setOpen(true);
          }
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 10 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // 40 soniyadan keyin o'zi yopiladi (ustiga kelinsa kutadi)
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), 40_000);
    return () => clearTimeout(t);
  }, [open]);

  if (!open || tasks.length === 0 || quiet(pathname)) return null;
  const overdue = tasks.filter((t) => t.overdue).length;

  const shown = tasks.slice(0, 3);
  return (
    <aside
      role="status"
      aria-live="polite"
      aria-label="Bugungi vazifalar"
      className="fixed top-16 right-4 z-40 w-[min(22rem,calc(100vw-2rem))] panel shadow-pop p-4 animate-fadeIn"
    >
      <div className="flex items-start gap-2">
        <CalendarCheck2 size={18} aria-hidden className="text-primary mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Bugungi vazifalaringiz: {tasks.length} ta</p>
          {overdue > 0 && <p className="text-xs text-danger mt-0.5">{overdue} ta vazifaning muddati o&apos;tgan</p>}
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Yopish"
          className="size-8 -mr-1.5 -mt-1 grid place-items-center rounded-lg text-ink-soft hover:bg-panel-2 shrink-0"
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <ul className="mt-2 space-y-1">
        {shown.map((t) => (
          <li key={t.id}>
            <Link
              href={`/vazifalar?task=${t.id}`}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 min-h-8 hover:bg-panel-2"
            >
              <span className="text-xs text-ink-soft font-mono">#{t.number}</span>
              <span className="text-[13px] font-medium flex-1 truncate">{t.title}</span>
              <span className={cn("text-xs whitespace-nowrap", t.overdue ? "text-danger font-semibold" : "text-ink-soft")}>
                {t.dueDate ? (t.overdue ? fmtDate(t.dueDate) : "Bugun") : (PRIORITY_LABEL[t.priority as TaskPriority] ?? "Muddatsiz")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/vazifalar" onClick={() => setOpen(false)} className="btn-primary w-full justify-center text-sm mt-3">
        Ko&apos;rish{tasks.length > shown.length ? ` (yana ${tasks.length - shown.length} ta)` : ""}
      </Link>
    </aside>
  );
}
