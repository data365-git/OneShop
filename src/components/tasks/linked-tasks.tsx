"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ListTodo, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { postJson } from "@/components/finance/ui";
import type { TaskDepartment } from "@/lib/tasks-core";
import type { TaskListData } from "@/lib/tasks";
import TaskForm from "./task-form";
import { Avatar, BugBadge, DueText, StatusChip } from "./task-ui";

/**
 * Buyurtma yoki kontragent sahifasidagi vazifalar: shu yozuvga bog'langan
 * vazifalar va "Vazifa qo'shish" (bog'lanish oldindan to'ldirilgan).
 */
export default function LinkedTasks({
  order,
  counterparty,
  department,
  today,
  canWrite,
  me,
}: {
  order?: { id: string; orderNumber: string };
  counterparty?: { id: string; name: string };
  department?: TaskDepartment;
  today: string;
  canWrite: boolean;
  me: string;
}) {
  const [data, setData] = useState<TaskListData | null>(null);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);
  const query = order ? `orderId=${order.id}` : `counterpartyId=${counterparty?.id ?? ""}`;

  useEffect(() => {
    let cancelled = false;
    postJson<TaskListData>(`/api/vazifalar?${query}`, undefined, "GET")
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [query, version]);

  const statusOf = (id: string) => data?.statuses.find((s) => s.id === id);
  const tasks = (data?.tasks ?? []).filter((t) => !t.parentId);
  const openCount = tasks.filter((t) => !statusOf(t.statusId)?.isDone).length;

  return (
    <section className="panel p-5">
      <div className="flex items-center gap-2 mb-3">
        <ListTodo size={18} className="text-primary" />
        <h2 className="font-bold">Vazifalar</h2>
        {tasks.length > 0 && (
          <span className="text-xs text-ink-soft">
            {openCount} ochiq / {tasks.length}
          </span>
        )}
        {canWrite && data && data.departments.length > 0 && (
          <button onClick={() => setAdding(true)} className="ml-auto btn-soft text-sm inline-flex items-center gap-1">
            <Plus size={15} /> Vazifa
          </button>
        )}
      </div>
      {!data && <p className="text-sm text-ink-soft">Yuklanmoqda...</p>}
      {data && tasks.length === 0 && <p className="text-sm text-ink-soft">Bog&apos;langan vazifa yo&apos;q</p>}
      <ul className="space-y-1.5">
        {tasks.map((t) => {
          const st = statusOf(t.statusId);
          return (
            <li key={t.id}>
              <Link
                href={`/vazifalar?task=${t.id}`}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-border px-3 py-2 hover:border-primary/40"
              >
                <span className="text-xs text-ink-soft font-mono">#{t.number}</span>
                {t.isBug && <BugBadge />}
                <span className={cn("text-sm font-medium flex-1 min-w-0 truncate", st?.isDone && "line-through text-ink-soft")}>{t.title}</span>
                <StatusChip status={st} />
                <DueText due={t.dueDate} today={today} done={st?.isDone ?? false} />
                {t.assignee && <Avatar name={t.assignee.name} />}
              </Link>
            </li>
          );
        })}
      </ul>
      {adding && data && (
        <TaskForm
          departments={data.departments}
          statuses={data.statuses}
          // Boshqa xodimga vazifani faqat rahbariyat beradi
          people={data.canManage ? data.people : data.people.filter((p) => p.id === me)}
          me={me}
          preset={{ department, order: order ?? null, counterparty: counterparty ?? null }}
          onClose={() => setAdding(false)}
          onCreated={() => {
            setAdding(false);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}
