"use client";

import { useCallback, useState } from "react";
import { CalendarDays, Columns3, List, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import PageHeader from "@/components/page-header";
import { useDialog } from "@/components/use-dialog";
import { postJson } from "@/components/finance/ui";
import { DEPARTMENT_LABEL, compareTasks, isTodayTask, type TaskDepartment } from "@/lib/tasks-core";
import type { TaskListData } from "@/lib/tasks";
import { AddStatusButton, CardFieldsMenu, type StatusActions } from "./board-controls";
import TaskForm, { statusesForDept, type TaskPreset } from "./task-form";
import TaskSheet from "./task-sheet";
import { BoardView, CalendarView, ListView } from "./task-views";
import { DEFAULT_CARD_FIELDS, useLocalPref, type CardFields, type TaskStatusView, type TaskView } from "./task-ui";
import Select from "@/components/select";
import { FilterButton, FilterChips, FilterField, FilterPanel, SearchBox, type FilterChip } from "@/components/filters";

type View = "list" | "board" | "calendar";

const VIEWS: { key: View; label: string; icon: typeof List }[] = [
  { key: "list", label: "Ro'yxat", icon: List },
  { key: "board", label: "Doska", icon: Columns3 },
  { key: "calendar", label: "Kalendar", icon: CalendarDays },
];

function setTaskInUrl(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("task", id);
  else url.searchParams.delete("task");
  window.history.replaceState(window.history.state, "", url);
}

/**
 * Vazifalar: bo'limlar bo'yicha ro'yxat, doska (sudrab o'tkazish) va
 * kalendar. Filtrlar va ko'rinish shu brauzerda eslab qolinadi.
 */
export default function TasksPage({
  initial,
  me,
  today,
  canWrite,
  initialTask,
}: {
  initial: TaskListData;
  me: string;
  today: string;
  canWrite: boolean;
  initialTask: string | null;
}) {
  const [data, setData] = useState(initial);
  const [view, setView] = useLocalPref<View>("tasks.view", "list");
  const [deptPref, setDept] = useLocalPref<string>("tasks.dept", "all");
  const [fields, setFields] = useLocalPref<CardFields>("tasks.cardFields", DEFAULT_CARD_FIELDS);
  const [mine, setMine] = useState(false);
  const [bugs, setBugs] = useState(false);
  const [overdue, setOverdue] = useState(false);
  const [q, setQ] = useState("");
  const [assignee, setAssignee] = useState("");
  const [openId, setOpenId] = useState<string | null>(initialTask);
  const [preset, setPreset] = useState<TaskPreset | null>(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const { confirm, alert, Dialog } = useDialog();

  const dept = deptPref === "all" || data.departments.includes(deptPref as TaskDepartment) ? deptPref : "all";

  const reload = useCallback(async () => {
    try {
      setData(await postJson<TaskListData>("/api/vazifalar", undefined, "GET"));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Yuklab bo'lmadi");
    }
  }, [alert]);

  const open = (id: string | null) => {
    setOpenId(id);
    setTaskInUrl(id);
  };
  const closeSheet = useCallback(() => {
    setOpenId(null);
    setTaskInUrl(null);
  }, []);

  const upsert = (t: TaskView) =>
    setData((d) => ({
      ...d,
      tasks: d.tasks.some((x) => x.id === t.id) ? d.tasks.map((x) => (x.id === t.id ? t : x)) : [t, ...d.tasks],
    }));

  const statusById = new Map(data.statuses.map((s) => [s.id, s]));
  const isDone = (t: TaskView) => statusById.get(t.statusId)?.isDone ?? false;

  // ── Filtr ──
  const term = q.trim().toLowerCase();
  const filtered = data.tasks
    .filter((t) => {
      if (dept !== "all" && t.department !== dept) return false;
      if (mine && t.assignee?.id !== me) return false;
      if (bugs && !t.isBug) return false;
      if (overdue && (!t.dueDate || t.dueDate >= today || isDone(t))) return false;
      if (assignee === "none" ? t.assignee : assignee && t.assignee?.id !== assignee) return false;
      if (term) {
        const hay = `#${t.number} ${t.title} ${t.description ?? ""} ${t.order?.orderNumber ?? ""} ${t.counterparty?.name ?? ""}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    })
    .sort(compareTasks);
  const topLevel = filtered.filter((t) => !t.parentId);
  const columns: TaskStatusView[] = dept === "all" ? data.statuses : statusesForDept(data.statuses, dept as TaskDepartment);

  // ── Ko'rsatkichlar (tanlangan bo'lim bo'yicha) ──
  const inDept = data.tasks.filter((t) => dept === "all" || t.department === dept);
  const openCount = inDept.filter((t) => !t.parentId && !isDone(t)).length;
  const overdueCount = inDept.filter((t) => t.dueDate && t.dueDate < today && !isDone(t)).length;
  const myToday = data.tasks.filter((t) =>
    isTodayTask({ assigneeId: t.assignee?.id ?? null, dueDate: t.dueDate, priority: t.priority, done: isDone(t) }, me, today)
  ).length;

  // ── Amallar ──
  const move = async (taskId: string, statusId: string) => {
    const t = data.tasks.find((x) => x.id === taskId);
    const st = statusById.get(statusId);
    if (!t || !st || t.statusId === statusId) return;
    if (st.department && st.department !== t.department) {
      alert(`"${st.name}" ustuni faqat ${DEPARTMENT_LABEL[st.department]} bo'limi uchun`);
      return;
    }
    upsert({ ...t, statusId });
    try {
      const r = await postJson<{ task: TaskView }>(`/api/vazifalar/${taskId}`, { statusId }, "PATCH");
      upsert(r.task);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
      reload();
    }
  };

  const statusActions: StatusActions = {
    update: async (id, body) => {
      try {
        await postJson(`/api/vazifalar/holatlar/${id}`, body, "PATCH");
        await reload();
      } catch (e) {
        alert(e instanceof Error ? e.message : "Xatolik");
      }
    },
    remove: async (s, count) => {
      if (count > 0) {
        alert(`"${s.name}" ustunida ${count} ta vazifa bor. Avval ularni boshqa ustunga o'tkazing.`);
        return;
      }
      if (!(await confirm(`"${s.name}" ustuni o'chirilsinmi?`))) return;
      try {
        await postJson(`/api/vazifalar/holatlar/${s.id}`, undefined, "DELETE");
        await reload();
      } catch (e) {
        alert(e instanceof Error ? e.message : "Xatolik");
      }
    },
    create: async (body) => {
      try {
        await postJson("/api/vazifalar/holatlar", body);
        await reload();
        return true;
      } catch (e) {
        alert(e instanceof Error ? e.message : "Xatolik");
        return false;
      }
    },
  };

  const canManageStatus = (s: TaskStatusView) =>
    canWrite && (data.canManage || (s.department !== null && s.department !== "general" && data.departments.includes(s.department)));
  const statusScopes: (TaskDepartment | null)[] = !canWrite
    ? []
    : data.canManage
      ? [null, ...(dept !== "all" && dept !== "general" ? [dept as TaskDepartment] : data.departments.filter((d) => d !== "general"))]
      : (dept !== "all" ? [dept as TaskDepartment] : data.departments).filter((d) => d !== "general");

  // Faol filtrlar (panel yopiqligida chip bo'lib ko'rinadi)
  const chips: FilterChip[] = [];
  if (assignee)
    chips.push({
      key: "assignee",
      label: `Mas'ul: ${assignee === "none" ? "mas'ulsiz" : (data.people.find((p) => p.id === assignee)?.name ?? "...")}`,
      onRemove: () => setAssignee(""),
    });
  if (mine) chips.push({ key: "mine", label: "Faqat meniki", onRemove: () => setMine(false) });
  if (overdue) chips.push({ key: "overdue", label: "Muddati o'tgan", onRemove: () => setOverdue(false) });
  if (bugs) chips.push({ key: "bugs", label: "Xato (bug)", onRemove: () => setBugs(false) });
  const resetFilters = () => {
    setAssignee("");
    setMine(false);
    setOverdue(false);
    setBugs(false);
  };

  const newTask = (p: TaskPreset = {}) =>
    setPreset({ department: dept !== "all" ? (dept as TaskDepartment) : undefined, ...p });

  return (
    <div>
      <PageHeader
        title="Vazifalar"
        subtitle="Bo'limlar ishi: kim, nima, qachongacha"
        actions={
          canWrite && (
            <button onClick={() => newTask()} className="btn-primary hidden sm:inline-flex items-center gap-1.5">
              <Plus size={16} /> Vazifa
            </button>
          )
        }
      />

      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="panel px-4 py-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">Ochiq vazifalar</div>
          <div className="text-[22px] font-extrabold tabular-nums mt-0.5">{openCount}</div>
        </div>
        <button onClick={() => setOverdue(!overdue)} className={cn("panel px-4 py-3 text-left", overdue && "!border-danger")}>
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">Muddati o&apos;tgan</div>
          <div className={cn("text-[22px] font-extrabold tabular-nums mt-0.5", overdueCount > 0 && "text-danger")}>{overdueCount}</div>
        </button>
        <button
          onClick={() => {
            setMine(true);
            setView("list");
          }}
          className={cn("panel px-4 py-3 text-left", mine && "!border-primary")}
        >
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">Bugun menga</div>
          <div className={cn("text-[22px] font-extrabold tabular-nums mt-0.5", myToday > 0 && "text-amber-600")}>{myToday}</div>
        </button>
      </div>

      {/* Bo'limlar - tablar (faol: to'q fon) */}
      <div className="flex gap-1 overflow-x-auto pb-1 mb-3 -mx-4 px-4 md:mx-0 md:px-0">
        {[{ key: "all", label: "Hammasi", count: null as number | null }, ...data.departments.map((d) => ({
          key: d as string,
          label: DEPARTMENT_LABEL[d],
          count: data.tasks.filter((t) => t.department === d && !t.parentId && !isDone(t)).length,
        }))].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setDept(t.key)}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
              dept === t.key ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]" : "text-slate-600 hover:text-ink hover:bg-slate-100"
            )}
          >
            {t.label}
            {t.count !== null && <span className="text-[11px] opacity-70 tabular-nums">{t.count}</span>}
          </button>
        ))}
      </div>

      <div className="mb-4 space-y-3">
        <div className="flex items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Qidirish: nom, #raqam, buyurtma..." />
          <FilterButton open={filtersOpen} activeCount={chips.length} onToggle={() => setFiltersOpen((o) => !o)} />
          <div className="inline-flex shrink-0 rounded-xl border border-border bg-panel-2 p-1 gap-1" role="group" aria-label="Ko'rinish">
            {VIEWS.map((v) => (
              <button
                key={v.key}
                onClick={() => setView(v.key)}
                title={v.label}
                aria-pressed={view === v.key}
                className={cn(
                  "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-bold transition-colors",
                  view === v.key ? "bg-panel text-ink shadow-sm" : "text-ink-soft hover:text-ink"
                )}
              >
                <v.icon size={15} />
                <span className="hidden lg:inline">{v.label}</span>
              </button>
            ))}
          </div>
          {view === "board" && (
            <div className="hidden md:flex items-center gap-2">
              <CardFieldsMenu value={fields} onChange={setFields} />
              <AddStatusButton scopes={statusScopes} actions={statusActions} />
            </div>
          )}
        </div>

        {filtersOpen && (
          <FilterPanel activeCount={chips.length} onReset={resetFilters} onClose={closeFilters}>
            <FilterField label="Mas'ul">
              <Select
                value={assignee}
                onChange={setAssignee}
                options={[
                  { value: "", label: "Barcha mas'ullar" },
                  { value: "none", label: "Mas'ulsiz" },
                  ...data.people.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            </FilterField>
            <FilterField label="Holat">
              <div className="flex flex-col gap-2 pt-1">
                {[
                  { on: mine, set: setMine, label: "Faqat menga biriktirilgan" },
                  { on: overdue, set: setOverdue, label: "Muddati o'tgan" },
                  { on: bugs, set: setBugs, label: "Dasturdagi xato (bug) vazifalari" },
                ].map((o) => (
                  <label key={o.label} className="flex items-center gap-2 text-[13px] cursor-pointer">
                    <input type="checkbox" checked={o.on} onChange={() => o.set(!o.on)} className="accent-primary size-4" />
                    {o.label}
                  </label>
                ))}
              </div>
            </FilterField>
          </FilterPanel>
        )}
        {!filtersOpen && <FilterChips chips={chips} onReset={resetFilters} />}
        {view === "board" && (
          <div className="flex md:hidden items-center gap-2">
            <CardFieldsMenu value={fields} onChange={setFields} />
            <AddStatusButton scopes={statusScopes} actions={statusActions} />
          </div>
        )}
      </div>

      {view === "list" && (
        <ListView tasks={topLevel} statuses={columns} today={today} onOpen={open} onAdd={(statusId) => newTask({ statusId })} canWrite={canWrite} />
      )}
      {view === "board" && (
        <BoardView
          tasks={topLevel}
          statuses={columns}
          today={today}
          fields={fields}
          onOpen={open}
          onMove={move}
          onAdd={(statusId) => newTask({ statusId })}
          canWrite={canWrite}
          canManageStatus={canManageStatus}
          statusActions={statusActions}
        />
      )}
      {view === "calendar" && (
        <CalendarView
          tasks={filtered}
          statuses={data.statuses}
          today={today}
          month={month}
          onMonth={setMonth}
          onOpen={open}
          onAddOnDay={(d) => newTask({ dueDate: d })}
          canWrite={canWrite}
        />
      )}

      {canWrite && (
        <button
          onClick={() => newTask()}
          aria-label="Yangi vazifa"
          className="sm:hidden fixed right-4 bottom-5 z-30 w-14 h-14 rounded-full bg-primary text-white shadow-xl grid place-items-center"
        >
          <Plus size={24} />
        </button>
      )}

      {preset && (
        <TaskForm
          departments={data.departments}
          statuses={data.statuses}
          // Boshqa xodimga vazifani faqat rahbariyat beradi
          people={data.canManage ? data.people : data.people.filter((p) => p.id === me)}
          preset={preset}
          me={me}
          onClose={() => setPreset(null)}
          onCreated={(t) => {
            upsert(t);
            setPreset(null);
            open(t.id);
          }}
        />
      )}

      {openId && (
        <TaskSheet
          key={openId}
          taskId={openId}
          statuses={data.statuses}
          departments={data.departments}
          people={data.people}
          allTasks={data.tasks}
          me={me}
          today={today}
          canWrite={canWrite}
          onClose={closeSheet}
          onChanged={upsert}
          onDeleted={(id) => {
            setData((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== id && t.parentId !== id) }));
            closeSheet();
          }}
          onOpen={open}
        />
      )}
      {Dialog}
    </div>
  );
}
