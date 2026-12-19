"use client";

import { useId, useRef, useState } from "react";
import { Bug } from "lucide-react";
import DatePicker from "@/components/date-picker";
import Modal from "@/components/modal";
import { toast } from "@/components/toast";
import { Field, inputClass, postJson } from "@/components/finance/ui";
import { DEPARTMENT_LABEL, PRIORITY_LABEL, TASK_PRIORITIES, type TaskDepartment, type TaskPriority } from "@/lib/tasks-core";
import type { PersonRef } from "@/lib/tasks";
import LinkPicker, { type TaskLinks } from "./link-picker";
import { Pill, type TaskStatusView, type TaskView } from "./task-ui";
import { NativeSelect } from "@/components/select";

export interface TaskPreset {
  department?: TaskDepartment;
  statusId?: string;
  dueDate?: string;
  order?: TaskLinks["order"];
  counterparty?: TaskLinks["counterparty"];
}

/** Holat ro'yxati: umumiy + shu bo'limniki */
export function statusesForDept(statuses: TaskStatusView[], dept: TaskDepartment): TaskStatusView[] {
  return statuses.filter((s) => s.department === null || s.department === dept);
}

export default function TaskForm({
  departments,
  statuses,
  people,
  preset,
  me,
  onClose,
  onCreated,
}: {
  departments: TaskDepartment[];
  statuses: TaskStatusView[];
  people: PersonRef[];
  preset?: TaskPreset;
  me: string;
  onClose: () => void;
  /** again=true: "Qo'shish va yana" - oyna ochiq qoladi */
  onCreated: (task: TaskView, again: boolean) => void;
}) {
  const firstDept = preset?.department && departments.includes(preset.department) ? preset.department : departments[0] ?? "general";
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [department, setDepartment] = useState<TaskDepartment>(firstDept);
  const [statusId, setStatusId] = useState(preset?.statusId ?? "");
  const [priority, setPriority] = useState<TaskPriority | "">("");
  const [assigneeId, setAssigneeId] = useState(me);
  const [dueDate, setDueDate] = useState(preset?.dueDate ?? "");
  const [isBug, setIsBug] = useState(false);
  const [links, setLinks] = useState<TaskLinks>({ order: preset?.order ?? null, counterparty: preset?.counterparty ?? null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [again, setAgain] = useState(false);
  const busyRef = useRef(false);
  const titleId = useId();
  const titleRef = useRef<HTMLInputElement>(null);

  const deptStatuses = statusesForDept(statuses, department);
  const validStatus = deptStatuses.some((s) => s.id === statusId) ? statusId : "";

  const submit = async () => {
    if (busyRef.current) return;
    if (!title.trim()) {
      setError("Vazifa nomini yozing");
      titleRef.current?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await postJson<{ task: TaskView }>("/api/vazifalar", {
        title,
        description: description || null,
        department,
        statusId: validStatus || undefined,
        priority: priority || null,
        isBug,
        assigneeId: assigneeId || null,
        dueDate: dueDate || null,
        orderId: links.order?.id ?? null,
        counterpartyId: links.counterparty?.id ?? null,
      });
      toast.success(`Vazifa qo'shildi: #${r.task.number}`);
      onCreated(r.task, again);
      if (again) {
        // Keyingisini yozish uchun: faqat nom va izoh tozalanadi
        setTitle("");
        setDescription("");
        titleRef.current?.focus();
        busyRef.current = false;
        setBusy(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Xatolik");
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title="Yangi vazifa"
      size="lg"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty={title.trim() !== "" || description.trim() !== ""}
      footer={
        <>
          {error && (
            <p role="alert" className="mr-auto self-center text-sm text-danger">
              {error}
            </p>
          )}
          <label className="inline-flex items-center gap-2 text-[13px] text-ink-soft cursor-pointer mr-auto sm:mr-0 sm:self-center">
            <input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} className="accent-primary size-4" />
            Qo&apos;shib, yana bittasini
          </label>
          <button type="button" onClick={onClose} disabled={busy} className="btn-soft">
            Bekor qilish
          </button>
          <button type="submit" disabled={busy} aria-busy={busy} className="btn-primary">
            Qo&apos;shish
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor={titleId} className="block text-[11px] font-bold text-ink-soft mb-1">
            Nomi <span className="text-danger" aria-hidden>*</span>
          </label>
          <input
            id={titleId}
            ref={titleRef}
            autoFocus
            required
            aria-required="true"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={300}
            className={inputClass}
            placeholder="Masalan: B-1024 uchun o'lcham olish"
          />
        </div>
        <Field label="Izoh" className="sm:col-span-2">
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={inputClass} placeholder="Batafsil (ixtiyoriy)" />
        </Field>
        <Field label="Bo'lim">
          <NativeSelect value={department} onChange={(e) => setDepartment(e.target.value as TaskDepartment)} className={inputClass}>
            {departments.map((d) => (
              <option key={d} value={d}>
                {DEPARTMENT_LABEL[d]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Holat">
          <NativeSelect value={validStatus} onChange={(e) => setStatusId(e.target.value)} className={inputClass}>
            <option value="">Birinchi holat</option>
            {deptStatuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Mas'ul">
          <NativeSelect value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className={inputClass}>
            <option value="">Belgilanmagan</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.id === me ? " (men)" : ""}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Muddat">
          <DatePicker value={dueDate} onChange={setDueDate} placeholder="Muddatsiz" />
        </Field>
        <Field label="Ustuvorlik">
          <div className="flex flex-wrap gap-1.5">
            {(["", ...TASK_PRIORITIES] as const).map((p) => (
              <Pill key={p || "none"} active={priority === p} onClick={() => setPriority(p)}>
                {p ? PRIORITY_LABEL[p] : "Yo'q"}
              </Pill>
            ))}
          </div>
        </Field>
        <Field label="Turi">
          <Pill active={isBug} danger onClick={() => setIsBug(!isBug)}>
            <Bug size={13} /> Xato / muammo
          </Pill>
        </Field>
        <Field label="Bog'lash (buyurtma, mijoz, ta'minotchi)" className="sm:col-span-2">
          <LinkPicker value={links} onChange={setLinks} />
        </Field>
      </div>
    </Modal>
  );
}
