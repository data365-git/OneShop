"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, MoreHorizontal, Plus, Settings2, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { COLOR_NAMES } from "@/components/finance/colors";
import { inputClass } from "@/components/finance/ui";
import { DEPARTMENT_LABEL, type TaskDepartment } from "@/lib/tasks-core";
import { CARD_FIELD_LABEL, COLOR_LABEL, StatusDot, type CardFields, type TaskStatusView } from "./task-ui";
import { NativeSelect } from "@/components/select";

export interface StatusActions {
  update: (id: string, body: { name?: string; color?: string; isDone?: boolean; move?: "left" | "right" }) => void;
  remove: (s: TaskStatusView, count: number) => void;
  create: (body: { name: string; color: string; department: TaskDepartment | null; isDone: boolean }) => Promise<boolean>;
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {COLOR_NAMES.map((c) => (
        <button
          key={c}
          type="button"
          title={COLOR_LABEL[c]}
          aria-label={COLOR_LABEL[c]}
          onClick={() => onChange(c)}
          className={cn("w-6 h-6 rounded-full grid place-items-center border-2", value === c ? "border-ink" : "border-transparent")}
        >
          <StatusDot color={c} className="w-4 h-4" />
        </button>
      ))}
    </div>
  );
}

/** Ustun menyusi: nomi, rangi, joyi, "bajarildi" belgisi, o'chirish */
export function StatusColumnMenu({
  status,
  first,
  last,
  count,
  actions,
}: {
  status: TaskStatusView;
  first: boolean;
  last: boolean;
  count: number;
  actions: StatusActions;
}) {
  const { open, setOpen, ref } = usePopover();
  const [name, setName] = useState(status.name);
  const saveName = () => {
    if (name.trim() && name.trim() !== status.name) actions.update(status.id, { name: name.trim() });
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          setName(status.name);
          setOpen(!open);
        }}
        className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-ink hover:bg-panel"
        aria-label="Ustun sozlamalari"
      >
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <div className="absolute right-0 top-8 z-30 w-60 rounded-xl border border-border bg-panel shadow-xl p-3 space-y-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && (saveName(), setOpen(false))}
            maxLength={40}
            className={inputClass}
            aria-label="Ustun nomi"
          />
          <ColorPicker value={status.color} onChange={(c) => actions.update(status.id, { color: c })} />
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={status.isDone} onChange={(e) => actions.update(status.id, { isDone: e.target.checked })} />
            <CheckCircle2 size={14} className="text-success" /> Bajarilgan holat
          </label>
          <div className="flex items-center gap-1.5">
            <button disabled={first} onClick={() => actions.update(status.id, { move: "left" })} className="btn-soft !px-2 flex-1" aria-label="Chapga">
              <ArrowLeft size={14} />
            </button>
            <button disabled={last} onClick={() => actions.update(status.id, { move: "right" })} className="btn-soft !px-2 flex-1" aria-label="O'ngga">
              <ArrowRight size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                actions.remove(status, count);
              }}
              className="btn-soft !px-2 flex-1 !text-danger"
              aria-label="O'chirish"
            >
              <Trash2 size={14} />
            </button>
          </div>
          {status.department === null && <p className="text-[11px] text-ink-soft">Umumiy holat - hamma bo&apos;limda ko&apos;rinadi</p>}
        </div>
      )}
    </div>
  );
}

/** Yangi ustun: umumiy (rahbariyat) yoki bo'limniki */
export function AddStatusButton({
  scopes,
  actions,
}: {
  scopes: (TaskDepartment | null)[];
  actions: StatusActions;
}) {
  const { open, setOpen, ref } = usePopover();
  const [name, setName] = useState("");
  const [color, setColor] = useState("slate");
  const [scope, setScope] = useState<string>(scopes[0] ?? "");
  const [isDone, setIsDone] = useState(false);
  if (scopes.length === 0) return null;
  const submit = async () => {
    if (!name.trim()) return;
    const ok = await actions.create({ name: name.trim(), color, department: (scope || null) as TaskDepartment | null, isDone });
    if (ok) {
      setName("");
      setIsDone(false);
      setOpen(false);
    }
  };
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className="btn-soft text-sm inline-flex items-center gap-1.5">
        <Plus size={15} /> Ustun
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-30 w-64 rounded-xl border border-border bg-panel shadow-xl p-3 space-y-3">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="Ustun nomi"
            maxLength={40}
            className={inputClass}
          />
          <ColorPicker value={color} onChange={setColor} />
          <NativeSelect value={scope} onChange={(e) => setScope(e.target.value)} className={inputClass} aria-label="Qayerda">
            {scopes.map((s) => (
              <option key={s ?? ""} value={s ?? ""}>
                {s ? `Faqat ${DEPARTMENT_LABEL[s]}` : "Umumiy (hamma bo'lim)"}
              </option>
            ))}
          </NativeSelect>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={isDone} onChange={(e) => setIsDone(e.target.checked)} /> Bajarilgan holat
          </label>
          <button onClick={submit} disabled={!name.trim()} className="btn-primary w-full">
            Qo&apos;shish
          </button>
        </div>
      )}
    </div>
  );
}

/** Kartada qaysi maydonlar ko'rinishi */
export function CardFieldsMenu({ value, onChange }: { value: CardFields; onChange: (v: CardFields) => void }) {
  const { open, setOpen, ref } = usePopover();
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className="btn-soft text-sm inline-flex items-center gap-1.5" aria-label="Karta maydonlari">
        <Settings2 size={15} /> <span className="hidden sm:inline">Karta</span>
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-30 w-56 rounded-xl border border-border bg-panel shadow-xl p-2">
          {(Object.keys(CARD_FIELD_LABEL) as (keyof CardFields)[]).map((k) => (
            <label key={k} className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-lg hover:bg-gray-50 dark:hover:bg-white/5 cursor-pointer">
              <input type="checkbox" checked={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} />
              {CARD_FIELD_LABEL[k]}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
