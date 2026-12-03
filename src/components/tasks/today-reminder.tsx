"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Overlay } from "@/components/finance/modals";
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

/**
 * "Bugungi vazifalaringiz": menga berilgan, bajarilmagan va muddati bugun
 * yoki o'tgan vazifalar. 10 daqiqada yangilanadi, oyna soatiga bir marta.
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
          if (list.length > 0 && dueForShow() && !window.location.pathname.startsWith("/vazifalar")) {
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

  if (!open || tasks.length === 0 || pathname.startsWith("/vazifalar")) return null;
  const overdue = tasks.filter((t) => t.overdue).length;

  return (
    <Overlay
      title={
        <span className="inline-flex items-center gap-2">
          <CalendarCheck2 size={20} className="text-primary" /> Bugungi vazifalaringiz ({tasks.length} ta)
        </span>
      }
      onClose={() => setOpen(false)}
      size="max-w-lg"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button onClick={() => setOpen(false)} className="btn-soft">
            Keyinroq
          </button>
          <Link href="/vazifalar" onClick={() => setOpen(false)} className="btn-primary">
            Vazifalarga o&apos;tish
          </Link>
        </div>
      }
    >
      {overdue > 0 && <p className="text-sm text-danger mb-3">{overdue} ta vazifaning muddati o&apos;tgan</p>}
      <ul className="space-y-1.5">
        {tasks.map((t) => (
          <li key={t.id}>
            <Link
              href={`/vazifalar?task=${t.id}`}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 hover:border-primary/40"
            >
              <span className="text-xs text-ink-soft font-mono">#{t.number}</span>
              <span className="text-sm font-medium flex-1 truncate">{t.title}</span>
              {t.order && <span className="text-xs text-primary">{t.order}</span>}
              <span className={cn("text-xs whitespace-nowrap", t.overdue ? "text-danger font-semibold" : "text-ink-soft")}>
                {t.dueDate ? (t.overdue ? `Muddat: ${fmtDate(t.dueDate)}` : "Bugun") : PRIORITY_LABEL[t.priority as TaskPriority] ?? "Muddatsiz"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Overlay>
  );
}
