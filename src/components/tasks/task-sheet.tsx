"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bug, Check, ExternalLink, History, Link2, Lock, MessageSquare, Plus, RotateCcw, Send, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import DatePicker from "@/components/date-picker";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import { isTopLayer, lockScroll, useFocusTrap } from "@/components/use-focus-trap";
import { Field, inputClass, postJson } from "@/components/finance/ui";
import { DEPARTMENT_LABEL, PRIORITY_LABEL, TASK_PRIORITIES, type TaskDepartment, type TaskPriority } from "@/lib/tasks-core";
import type { PersonRef, TaskEventView } from "@/lib/tasks";
import LinkPicker from "./link-picker";
import { statusesForDept } from "./task-form";
import { Avatar, Pill, StatusChip, fmtDate, fmtDateTime, type TaskStatusView, type TaskView } from "./task-ui";
import { NativeSelect } from "@/components/select";

interface Detail {
  task: TaskView;
  subtasks: TaskView[];
  events: TaskEventView[];
  canDelete: boolean;
  /** Mazmunini o'zgartira oladi (qo'shgan odam yoki rahbariyat) */
  canEdit: boolean;
  /** Boshqa xodimga bera oladi (rahbariyat) */
  canAssign: boolean;
}

const EVENT_ICON = {
  comment: MessageSquare,
  created: Plus,
  status: Check,
  edited: History,
};

/**
 * Vazifa oynasi: kompyuterda o'ngdan, telefonda pastdan chiqadi. Maydonlar
 * joyida tahrirlanadi; har o'zgarish faollik tarixiga yoziladi.
 */
export default function TaskSheet({
  taskId,
  statuses,
  departments,
  people,
  allTasks,
  me,
  today,
  canWrite,
  onClose,
  onChanged,
  onDeleted,
  onOpen,
}: {
  taskId: string;
  statuses: TaskStatusView[];
  departments: TaskDepartment[];
  people: PersonRef[];
  allTasks: TaskView[];
  me: string;
  today: string;
  canWrite: boolean;
  onClose: () => void;
  onChanged: (t: TaskView) => void;
  onDeleted: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [title, setTitle] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [subTitle, setSubTitle] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  // Maydon o'zgarishi serverga ketayotgan paytlar soni
  const [saving, setSaving] = useState(0);
  const [savedFlash, setSavedFlash] = useState(false);
  const { confirm, Dialog } = useDialog();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, true, { initialFocus: "container" });

  const reload = () =>
    postJson<Detail>(`/api/vazifalar/${taskId}`, undefined, "GET")
      .then(setDetail)
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    let cancelled = false;
    postJson<Detail>(`/api/vazifalar/${taskId}`, undefined, "GET")
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  // Yozilgan, lekin yuborilmagan matn bormi (izoh, kichik vazifa, tahrirdagi sarlavha / izoh)
  const unsent =
    comment.trim() !== "" ||
    subTitle.trim() !== "" ||
    (title !== null && title.trim() !== (detail?.task.title ?? "")) ||
    (description !== null && description.trim() !== (detail?.task.description ?? ""));

  const latest = useRef({ onClose, unsent, confirm });
  useEffect(() => {
    latest.current = { onClose, unsent, confirm };
  });

  const requestClose = async () => {
    const cur = latest.current;
    if (cur.unsent) {
      const ok = await cur.confirm("Yozilgan matn yuborilmagan. Oyna yopilsa, u yo'qoladi.", {
        title: "Oynani yopish",
        confirmLabel: "Yopish",
        cancelLabel: "Davom etish",
      });
      if (!ok) return;
    }
    cur.onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ochiq ro'yxat (Select, DatePicker) yoki tasdiq oynasi bo'lsa - ular Esc'ni oladi
      if (e.key !== "Escape" || e.defaultPrevented || !isTopLayer(panelRef.current)) return;
      e.preventDefault();
      void requestClose();
    };
    window.addEventListener("keydown", onKey);
    const unlock = lockScroll();
    return () => {
      window.removeEventListener("keydown", onKey);
      unlock();
    };
    // requestClose faqat `latest` ref'dan o'qiydi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = async (body: Record<string, unknown>, id = taskId, okMessage?: string) => {
    setError("");
    setSaving((n) => n + 1);
    try {
      const r = await postJson<{ task: TaskView }>(`/api/vazifalar/${id}`, body, "PATCH");
      onChanged(r.task);
      await reload();
      setSavedFlash(true);
      if (okMessage) toast.success(okMessage);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setSaving((n) => n - 1);
    }
  };

  useEffect(() => {
    if (!savedFlash) return;
    const t = setTimeout(() => setSavedFlash(false), 1800);
    return () => clearTimeout(t);
  }, [savedFlash]);

  const task = detail?.task;
  const deptStatuses = task ? statusesForDept(statuses, task.department) : [];
  const doneStatus = deptStatuses.find((s) => s.isDone);
  const openStatus = deptStatuses.find((s) => !s.isDone);
  const isDone = (t: TaskView) => statuses.find((s) => s.id === t.statusId)?.isDone ?? false;
  const ro = !canWrite;
  // Birov bergan vazifa: mas'ul faqat holatini o'zgartiradi
  const locked = ro || !detail?.canEdit;
  const assignable = detail?.canAssign ? people : people.filter((p) => p.id === me || p.id === task?.assignee?.id);

  const addSubtask = async () => {
    if (!task || !subTitle.trim() || busy) return;
    setBusy(true);
    try {
      const r = await postJson<{ task: TaskView }>("/api/vazifalar", {
        title: subTitle,
        department: task.department,
        parentId: task.id,
        assigneeId: detail?.canAssign ? (task.assignee?.id ?? null) : me,
      });
      onChanged(r.task);
      setSubTitle("");
      await reload();
      const parent = await postJson<Detail>(`/api/vazifalar/${task.id}`, undefined, "GET");
      onChanged(parent.task);
      toast.success("Kichik vazifa qo'shildi");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };

  const toggleSub = async (s: TaskView) => {
    const target = isDone(s) ? openStatus : doneStatus;
    if (!target) return;
    await patch({ statusId: target.id }, s.id);
    if (task) {
      const parent = await postJson<Detail>(`/api/vazifalar/${task.id}`, undefined, "GET").catch(() => null);
      if (parent) onChanged(parent.task);
    }
  };

  const sendComment = async () => {
    if (!comment.trim() || busy) return;
    setBusy(true);
    try {
      await postJson(`/api/vazifalar/${taskId}/comments`, { text: comment });
      setComment("");
      await reload();
      if (task) onChanged({ ...task, commentCount: task.commentCount + 1 });
      toast.success("Izoh qo'shildi");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!task) return;
    const subs = detail?.subtasks.length ?? 0;
    const ok = await confirm(`#${task.number} "${task.title}" o'chirilsinmi?${subs ? ` Uning ${subs} ta kichik vazifasi ham o'chadi.` : ""}`, {
      title: "Vazifani o'chirish",
      confirmLabel: "O'chirish",
    });
    if (!ok) return;
    try {
      await postJson(`/api/vazifalar/${task.id}`, undefined, "DELETE");
      toast.success(`#${task.number} o'chirildi`);
      onDeleted(task.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    }
  };

  const parent = task?.parentId ? allTasks.find((t) => t.id === task.parentId) : null;
  const relatedOptions = allTasks.filter((t) => t.id !== taskId && !t.parentId);

  return (
    <>
    <div
      data-no-row-click
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-scrim backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && void requestClose()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Vazifa"
        tabIndex={-1}
        className="bg-panel w-full sm:max-w-xl max-h-[92dvh] sm:max-h-none sm:h-full rounded-t-2xl sm:rounded-none sm:rounded-l-2xl shadow-2xl flex flex-col animate-fadeIn outline-none"
      >
        <div className="flex items-center gap-2 px-5 py-3 border-b border-border">
          <span className="text-sm font-bold text-ink-soft">{task ? `#${task.number}` : "…"}</span>
          {task && <StatusChip status={statuses.find((s) => s.id === task.statusId)} />}
          {task?.isBug && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-danger text-white">
              <Bug size={10} /> XATO
            </span>
          )}
          <div className="ml-auto flex items-center gap-1">
            <span role="status" aria-live="polite" className="text-xs text-ink-soft mr-1 min-w-16 text-right">
              {saving > 0 ? "Saqlanmoqda…" : savedFlash ? "Saqlandi" : ""}
            </span>
            {task && canWrite && (doneStatus || isDone(task)) && (
              isDone(task) ? (
                <button
                  type="button"
                  disabled={!openStatus || saving > 0}
                  aria-busy={saving > 0}
                  onClick={() => openStatus && patch({ statusId: openStatus.id }, taskId, "Vazifa qayta ochildi")}
                  className="btn-soft text-sm inline-flex items-center gap-1.5"
                >
                  <RotateCcw size={14} aria-hidden /> Qayta ochish
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving > 0}
                  aria-busy={saving > 0}
                  onClick={() => doneStatus && patch({ statusId: doneStatus.id }, taskId, "Vazifa bajarildi")}
                  className="btn-primary text-sm inline-flex items-center gap-1.5"
                >
                  <Check size={14} strokeWidth={3} aria-hidden /> Bajarildi
                </button>
              )
            )}
            {detail?.canDelete && canWrite && (
              <button type="button" onClick={remove} title="O'chirish" aria-label="O'chirish" className="size-9 grid place-items-center rounded-lg text-ink-soft hover:text-danger hover:bg-danger/10">
                <Trash2 size={17} aria-hidden />
              </button>
            )}
            <button type="button" onClick={() => void requestClose()} aria-label="Yopish" className="size-9 grid place-items-center rounded-lg text-ink-soft hover:bg-gray-100 dark:hover:bg-white/5">
              <X size={18} aria-hidden />
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger bg-danger/10 px-5 py-2 border-b border-danger/20 flex items-start gap-2">
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Xabarni yopish" className="shrink-0">
              <X size={14} aria-hidden />
            </button>
          </p>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {!task && !error && <p className="text-sm text-ink-soft">Yuklanmoqda…</p>}
          {task && (
            <>
              {!ro && !detail?.canEdit && (
                <p className="flex items-start gap-2 text-xs text-ink-soft bg-gray-100 rounded-xl px-3 py-2">
                  <Lock size={13} className="mt-0.5 shrink-0" />
                  <span>
                    Bu vazifani {task.createdBy?.name ?? "rahbariyat"} bergan. Siz holatini o&apos;zgartirishingiz, izoh va kichik vazifa
                    qo&apos;shishingiz mumkin.
                  </span>
                </p>
              )}
              {parent && (
                <button onClick={() => onOpen(parent.id)} className="text-xs text-primary hover:underline">
                  ← #{parent.number} {parent.title}
                </button>
              )}
              <textarea
                value={title ?? task.title}
                readOnly={locked}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => {
                  if (title !== null && title.trim() && title.trim() !== task.title) patch({ title: title.trim() });
                  setTitle(null);
                }}
                rows={1}
                className="w-full resize-none bg-transparent text-xl font-bold outline-none rounded-lg focus:bg-gray-50 dark:focus:bg-white/5 px-1 -mx-1 field-sizing-content"
              />

              <div className="grid grid-cols-2 gap-3">
                <Field label="Holat">
                  <NativeSelect value={task.statusId} disabled={ro} onChange={(e) => patch({ statusId: e.target.value })} className={inputClass}>
                    {deptStatuses.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Bo'lim">
                  <NativeSelect
                    value={task.department}
                    disabled={locked || !!task.parentId}
                    onChange={(e) => patch({ department: e.target.value })}
                    className={inputClass}
                  >
                    {[...new Set([task.department, ...departments])].map((d) => (
                      <option key={d} value={d}>
                        {DEPARTMENT_LABEL[d]}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Mas'ul">
                  <NativeSelect value={task.assignee?.id ?? ""} disabled={locked} onChange={(e) => patch({ assigneeId: e.target.value || null })} className={inputClass}>
                    <option value="">Belgilanmagan</option>
                    {assignable.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.id === me ? " (men)" : ""}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Muddat">
                  <DatePicker value={task.dueDate ?? ""} disabled={locked} onChange={(v) => patch({ dueDate: v || null })} placeholder="Muddatsiz" />
                </Field>
                <Field label="Ustuvorlik" className="col-span-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(["", ...TASK_PRIORITIES] as const).map((p) => (
                      <Pill key={p || "none"} disabled={locked} active={(task.priority ?? "") === p} onClick={() => patch({ priority: (p || null) as TaskPriority | null })}>
                        {p ? PRIORITY_LABEL[p] : "Yo'q"}
                      </Pill>
                    ))}
                    <Pill disabled={locked} active={task.isBug} danger onClick={() => patch({ isBug: !task.isBug })} className="ml-auto">
                      <Bug size={13} /> Xato
                    </Pill>
                  </div>
                </Field>
              </div>

              <Field label="Izoh">
                <textarea
                  value={description ?? task.description ?? ""}
                  readOnly={locked}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() => {
                    if (description !== null && description.trim() !== (task.description ?? "")) patch({ description: description.trim() || null });
                    setDescription(null);
                  }}
                  rows={4}
                  placeholder={locked ? "" : "Batafsil yozing…"}
                  className={cn(inputClass, "field-sizing-content min-h-24")}
                />
              </Field>

              <Field label="Bog'lanish">
                <LinkPicker
                  disabled={locked}
                  value={{ order: task.order, counterparty: task.counterparty }}
                  onChange={(v) => {
                    const body: Record<string, unknown> = {};
                    if ((v.order?.id ?? null) !== (task.order?.id ?? null)) body.orderId = v.order?.id ?? null;
                    if ((v.counterparty?.id ?? null) !== (task.counterparty?.id ?? null)) body.counterpartyId = v.counterparty?.id ?? null;
                    if (Object.keys(body).length) patch(body);
                  }}
                />
                {(task.order || task.counterparty) && (
                  <div className="flex flex-wrap gap-3 mt-2 text-xs">
                    {task.order && (
                      <Link href={`/buyurtmalar/${task.order.id}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                        <ExternalLink size={12} /> Buyurtmani ochish
                      </Link>
                    )}
                    {task.counterparty && (
                      <Link
                        href={task.counterparty.type === "CLIENT" ? `/mijozlar/${task.counterparty.id}` : `/kontragentlar/${task.counterparty.id}`}
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        <ExternalLink size={12} /> {task.counterparty.name}
                      </Link>
                    )}
                  </div>
                )}
              </Field>

              {!task.parentId && (
                <Field label="Bog'liq vazifa">
                  <div className="flex items-center gap-2">
                    <NativeSelect
                      value={task.related?.id ?? ""}
                      disabled={locked}
                      onChange={(e) => patch({ relatedTaskId: e.target.value || null })}
                      className={inputClass}
                    >
                      <option value="">Yo&apos;q</option>
                      {task.related && !relatedOptions.some((t) => t.id === task.related!.id) && (
                        <option value={task.related.id}>
                          #{task.related.number} {task.related.title}
                        </option>
                      )}
                      {relatedOptions.map((t) => (
                        <option key={t.id} value={t.id}>
                          #{t.number} {t.title}
                        </option>
                      ))}
                    </NativeSelect>
                    {task.related && (
                      <button type="button" onClick={() => onOpen(task.related!.id)} title="Ochish" aria-label="Bog'liq vazifani ochish" className="size-9 grid place-items-center rounded-lg text-primary hover:bg-primary/10 shrink-0">
                        <Link2 size={16} aria-hidden />
                      </button>
                    )}
                  </div>
                </Field>
              )}

              {!task.parentId && (
                <section>
                  <h3 className="text-xs font-medium text-ink-soft mb-2">
                    Kichik vazifalar {detail.subtasks.length > 0 && `(${detail.subtasks.filter(isDone).length}/${detail.subtasks.length})`}
                  </h3>
                  <div className="space-y-1">
                    {detail.subtasks.map((s) => {
                      const done = isDone(s);
                      return (
                        <div key={s.id} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-gray-50 dark:hover:bg-white/5">
                          <button
                            disabled={ro}
                            onClick={() => toggleSub(s)}
                            aria-label={done ? "Ochiq qilish" : "Bajarildi"}
                            className={cn(
                              "w-5 h-5 rounded-md border-2 grid place-items-center shrink-0",
                              done ? "bg-success border-success text-white" : "border-border hover:border-success"
                            )}
                          >
                            {done && <Check size={12} strokeWidth={3} />}
                          </button>
                          <button onClick={() => onOpen(s.id)} className={cn("flex-1 text-left text-sm truncate", done && "line-through text-ink-soft")}>
                            {s.title}
                          </button>
                          {s.dueDate && <span className="text-xs text-ink-soft">{fmtDate(s.dueDate)}</span>}
                          {s.assignee && <Avatar name={s.assignee.name} className="w-5 h-5 text-[10px]" />}
                        </div>
                      );
                    })}
                  </div>
                  {canWrite && (
                    <div className="flex items-center gap-2 mt-2">
                      <input
                        value={subTitle}
                        onChange={(e) => setSubTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addSubtask();
                          }
                        }}
                        placeholder="Kichik vazifa qo'shish…"
                        className={inputClass}
                      />
                      <button type="button" onClick={addSubtask} disabled={busy || !subTitle.trim()} aria-busy={busy} className="btn-soft shrink-0" aria-label="Kichik vazifa qo'shish">
                        <Plus size={16} aria-hidden />
                      </button>
                    </div>
                  )}
                </section>
              )}

              <section>
                <h3 className="text-xs font-medium text-ink-soft mb-2">Faollik</h3>
                <ol className="space-y-3">
                  {detail.events.map((e) => {
                    const Icon = EVENT_ICON[e.kind] ?? History;
                    return (
                      <li key={e.id} className="flex gap-2.5">
                        {e.kind === "comment" && e.author ? (
                          <Avatar name={e.author.name} className="w-7 h-7 mt-0.5" />
                        ) : (
                          <span className="w-7 h-7 rounded-full bg-gray-100 dark:bg-white/5 text-ink-soft grid place-items-center shrink-0">
                            <Icon size={13} />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs text-ink-soft">
                            <span className="font-semibold text-ink">{e.author?.name ?? "Tizim"}</span> · {fmtDateTime(e.createdAt)}
                          </div>
                          {e.kind === "comment" ? (
                            <p className="mt-1 text-sm whitespace-pre-wrap break-words rounded-xl rounded-tl-sm bg-gray-50 dark:bg-white/5 px-3 py-2">{e.text}</p>
                          ) : (
                            <p className="text-sm text-ink-soft">{e.text}</p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <p className="text-[11px] text-ink-soft mt-3">
                  Qo&apos;shgan: {task.createdBy?.name ?? "-"} · {fmtDateTime(task.createdAt)}
                  {task.completedAt && ` · Bajarilgan: ${fmtDateTime(task.completedAt)}`}
                  {task.dueDate && task.dueDate < today && !task.completedAt && " · muddati o'tgan"}
                </p>
              </section>
            </>
          )}
        </div>

        {task && canWrite && (
          <div className="border-t border-border px-5 py-3 flex items-end gap-2">
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) sendComment();
              }}
              rows={1}
              placeholder="Izoh yozing… (Ctrl+Enter)"
              className={cn(inputClass, "field-sizing-content max-h-32")}
            />
            <button type="button" onClick={sendComment} disabled={busy || !comment.trim()} aria-busy={busy} className="btn-primary shrink-0" aria-label="Izohni yuborish">
              <Send size={16} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </div>
    {Dialog}
    </>
  );
}

