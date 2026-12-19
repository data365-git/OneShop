"use client";

import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Lock, Pencil, Plus, RotateCcw, Search, ShieldCheck, Trash2, UserCog, Users } from "lucide-react";
import type { Role } from "@prisma/client";
import { cn } from "@/lib/utils";
import { useDialog } from "@/components/use-dialog";
import Modal from "@/components/modal";
import { toast } from "@/components/toast";
import { inputClass, postJson } from "@/components/finance/ui";
import { ACCESS_ACTIONS, ACCESS_ACTION_LABELS, ACCESS_GROUPS, ALL_PERMISSIONS as CATALOG, SPECIAL_PERMISSIONS, permissionLabel } from "@/lib/permissions-core";
import type { AccessPageData } from "@/lib/permissions";
import { NativeSelect } from "@/components/select";

type Mark = "added" | "removed";

// Bitta yoki bir nechta katakni o'zgartirish rejasi: yoqilganda "ko'rish"
// ham yoqiladi, "ko'rish" o'chirilganda shu bo'limning qolgan ruxsatlari ham
// o'chadi (ko'rishsiz o'zgartirish ma'nosiz).
function planToggle(current: ReadonlySet<string>, perms: string[], on: boolean): Map<string, boolean> {
  const work = new Set(current);
  const changes = new Map<string, boolean>();
  const set = (p: string, v: boolean) => {
    if (work.has(p) === v) return;
    if (v) work.add(p);
    else work.delete(p);
    changes.set(p, v);
  };
  for (const p of perms) {
    const [section, action] = p.split(".");
    if (on) {
      set(p, true);
      if (action !== "read" && ACCESS_GROUPS.some((g) => g.key === section && g.cells.read)) set(`${section}.read`, true);
    } else if (action === "read") {
      for (const a of ACCESS_ACTIONS) if (work.has(`${section}.${a}`)) set(`${section}.${a}`, false);
    } else {
      set(p, false);
    }
  }
  // Boshlang'ich holatga qaytgan katak o'zgarish emas
  for (const [p, v] of [...changes]) if (current.has(p) === v) changes.delete(p);
  return changes;
}

const cellPerms = (g: (typeof ACCESS_GROUPS)[number]) => ACCESS_ACTIONS.filter((a) => g.cells[a]).map((a) => `${g.key}.${a}`);

// ── Matritsa ───────────────────────────────────────────────────

function Matrix({
  value,
  onChange,
  disabled,
  pending,
  marks,
  markTitle,
}: {
  value: ReadonlySet<string>;
  onChange?: (changes: Map<string, boolean>) => void;
  disabled?: boolean;
  /** Serverga yuborilayotgan kataklar (faqat shu katak band) */
  pending?: ReadonlySet<string>;
  marks?: ReadonlyMap<string, Mark>;
  markTitle?: (m: Mark) => string;
}) {
  const editable = !!onChange && !disabled;
  const toggleMany = (perms: string[]) => {
    if (!editable || perms.length === 0) return;
    const allOn = perms.every((p) => value.has(p));
    const changes = planToggle(value, perms, !allOn);
    if (changes.size) onChange?.(changes);
  };
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase bg-panel-2 border-b border-border">
            <th className="text-left px-4 py-2.5 sticky left-0 z-[1] bg-panel-2">Bo&apos;lim</th>
            {ACCESS_ACTIONS.map((a) => {
              const perms = ACCESS_GROUPS.filter((g) => g.cells[a]).map((g) => `${g.key}.${a}`);
              return (
                <th key={a} className="px-3 py-2.5 text-center w-28">
                  {editable ? (
                    <button
                      type="button"
                      onClick={() => toggleMany(perms)}
                      title={`Butun ustunni yoqish yoki o'chirish: ${ACCESS_ACTION_LABELS[a]}`}
                      className="uppercase font-bold tracking-wider rounded-md px-2 py-1 min-h-8 hover:bg-border/60 hover:text-ink"
                    >
                      {ACCESS_ACTION_LABELS[a]}
                    </button>
                  ) : (
                    ACCESS_ACTION_LABELS[a]
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {ACCESS_GROUPS.map((g) => (
            <tr key={g.key} className="group border-b border-border/50 last:border-0 hover:bg-panel-2">
              <td className="px-4 py-1 font-medium sticky left-0 z-[1] bg-panel group-hover:bg-panel-2">
                {editable ? (
                  <button
                    type="button"
                    onClick={() => toggleMany(cellPerms(g))}
                    title="Butun qatorni yoqish yoki o'chirish"
                    className="text-left font-medium rounded-md px-1 -mx-1 py-1.5 min-h-8 hover:text-primary"
                  >
                    {g.label}
                  </button>
                ) : (
                  g.label
                )}
              </td>
              {ACCESS_ACTIONS.map((a) => {
                const hint = g.cells[a];
                if (!hint) {
                  return (
                    <td key={a} className="px-3 py-2 text-center text-ink-soft/40">
                      -
                    </td>
                  );
                }
                const p = `${g.key}.${a}`;
                const on = value.has(p);
                const mark = marks?.get(p);
                const busyCell = pending?.has(p);
                return (
                  <td key={a} className="px-3 py-1 text-center">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      aria-busy={busyCell || undefined}
                      aria-label={permissionLabel(p)}
                      title={`${hint}${mark && markTitle ? ` - ${markTitle(mark)}` : ""}`}
                      disabled={!editable || busyCell}
                      onClick={() => toggleMany([p])}
                      className={cn(
                        "relative inline-grid place-items-center w-8 h-8 rounded-lg border-2 transition",
                        on ? "bg-primary border-primary text-white" : "bg-panel border-border text-transparent",
                        editable && !busyCell && "hover:border-primary/60",
                        !editable && "cursor-default opacity-70",
                        busyCell && "animate-pulse cursor-progress",
                        mark && "ring-2 ring-offset-1 ring-offset-panel",
                        mark === "added" && "ring-emerald-500",
                        mark === "removed" && "ring-rose-500"
                      )}
                    >
                      <Check size={15} strokeWidth={3} aria-hidden />
                      {mark && (
                        <span
                          aria-hidden
                          className={cn(
                            "absolute -top-1.5 -right-1.5 grid place-items-center w-3.5 h-3.5 rounded-full text-[10px] font-black leading-none text-white",
                            mark === "added" ? "bg-emerald-600" : "bg-rose-600"
                          )}
                        >
                          {mark === "added" ? "+" : "-"}
                        </span>
                      )}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="bg-panel-2 border-y border-border">
            <td colSpan={ACCESS_ACTIONS.length + 1} className="px-4 py-2 text-[11px] tracking-wider font-bold text-ink-soft uppercase">
              Maxsus ruxsatlar (alohida beriladi, odatda faqat rahbarga)
            </td>
          </tr>
          {SPECIAL_PERMISSIONS.map((sp) => {
            const on = value.has(sp.perm);
            const mark = marks?.get(sp.perm);
            const busyCell = pending?.has(sp.perm);
            return (
              <tr key={sp.perm} data-special={sp.perm} className="group border-b border-border/50 last:border-0 hover:bg-panel-2">
                <td className="px-4 py-1 font-medium sticky left-0 z-[1] bg-panel group-hover:bg-panel-2">{sp.label}</td>
                <td colSpan={ACCESS_ACTIONS.length} className="px-3 py-1">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      aria-busy={busyCell || undefined}
                      aria-label={sp.label}
                      title={`${sp.hint}${mark && markTitle ? ` - ${markTitle(mark)}` : ""}`}
                      disabled={!editable || busyCell}
                      onClick={() => toggleMany([sp.perm])}
                      className={cn(
                        "relative inline-grid place-items-center w-8 h-8 rounded-lg border-2 transition shrink-0",
                        on ? "bg-primary border-primary text-white" : "bg-panel border-border text-transparent",
                        editable && !busyCell && "hover:border-primary/60",
                        !editable && "cursor-default opacity-70",
                        busyCell && "animate-pulse cursor-progress",
                        mark && "ring-2 ring-offset-1 ring-offset-panel",
                        mark === "added" && "ring-emerald-500",
                        mark === "removed" && "ring-rose-500"
                      )}
                    >
                      <Check size={15} strokeWidth={3} aria-hidden />
                    </button>
                    <span className="text-[12px] text-ink-soft">{sp.hint}</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function marksBetween(base: readonly string[], now: ReadonlySet<string>): Map<string, Mark> {
  const b = new Set(base);
  const out = new Map<string, Mark>();
  for (const g of ACCESS_GROUPS)
    for (const a of ACCESS_ACTIONS) {
      if (!g.cells[a]) continue;
      const p = `${g.key}.${a}`;
      if (now.has(p) && !b.has(p)) out.set(p, "added");
      if (!now.has(p) && b.has(p)) out.set(p, "removed");
    }
  for (const sp of SPECIAL_PERMISSIONS) {
    if (now.has(sp.perm) && !b.has(sp.perm)) out.set(sp.perm, "added");
    if (!now.has(sp.perm) && b.has(sp.perm)) out.set(sp.perm, "removed");
  }
  return out;
}

// Belgilar jadvaldagi katakchalar bilan bir xil ko'rinishda (halqa rangli)
function Legend({ added, removed }: { added: string; removed: string }) {
  const box = (ring: string, on: boolean) => (
    <span
      className={cn(
        "inline-grid place-items-center w-5 h-5 rounded-md border-2 ring-2 ring-offset-1 ring-offset-panel",
        on ? "bg-primary border-primary text-white" : "bg-panel border-border text-transparent",
        ring
      )}
    >
      <Check size={11} strokeWidth={3} />
    </span>
  );
  return (
    <div className="flex flex-wrap gap-4 text-[11px] text-ink-soft mt-3">
      <span className="inline-flex items-center gap-2">
        {box("ring-emerald-500", true)} {added}
      </span>
      <span className="inline-flex items-center gap-2">
        {box("ring-rose-500", false)} {removed}
      </span>
    </div>
  );
}

// ── Rol tahriri ────────────────────────────────────────────────

type Selected = { kind: "role"; role: Role } | { kind: "custom"; id: string };

function RoleEditor({
  data,
  selected,
  canEdit,
  onDeleted,
  onDirtyChange,
}: {
  data: AccessPageData;
  selected: Selected;
  canEdit: boolean;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const sys = selected.kind === "role" ? data.roles.find((r) => r.role === selected.role) : undefined;
  const custom = selected.kind === "custom" ? data.customRoles.find((c) => c.id === selected.id) : undefined;
  const saved = sys?.permissions ?? custom?.permissions ?? [];
  const locked = !!sys?.locked;
  const [draft, setDraft] = useState<string[] | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const shown = new Set(locked ? CATALOG : (draft ?? saved));
  const dirty = draft !== null && (draft.length !== saved.length || draft.some((p) => !saved.includes(p)));
  const marks = sys && !locked ? marksBetween(sys.defaults, shown) : undefined;
  const differsFromDefault = !!marks && marks.size > 0 && !dirty;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const label = sys?.label ?? custom?.label ?? "";
  const userCount = sys?.userCount ?? custom?.userCount ?? 0;
  const roleUrl = sys ? `/api/ruxsatlar/rollar/${sys.role}` : `/api/ruxsatlar/maxsus/${encodeURIComponent(custom?.id ?? "")}`;

  const change = (changes: Map<string, boolean>) => {
    const cur = new Set(draft ?? saved);
    for (const [p, v] of changes) {
      if (v) cur.add(p);
      else cur.delete(p);
    }
    setDraft([...cur].sort());
  };

  const run = async (fn: () => Promise<unknown>, done: string, after?: () => void) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
      setDraft(null);
      after?.();
      router.refresh();
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const save = () =>
    run(() => (sys ? postJson(roleUrl, { permissions: draft }, "PUT") : postJson(roleUrl, { permissions: draft }, "PATCH")), `${label}: ruxsatlar saqlandi`);

  const reset = async () => {
    if (await confirm(`${label} roli ruxsatlari koddagi standart holatga qaytarilsinmi?`, { danger: false, title: "Standartga qaytarish", confirmLabel: "Qaytarish" }))
      run(() => postJson(roleUrl, undefined, "DELETE"), `${label}: standart ruxsatlar qaytarildi`);
  };

  const remove = async () => {
    const msg =
      userCount > 0
        ? `"${label}" roli o'chirilsinmi? Unga biriktirilgan ${userCount} ta foydalanuvchi asosiy roliga qaytadi.`
        : `"${label}" roli o'chirilsinmi?`;
    if (!(await confirm(msg, { title: "Rolni o'chirish", confirmLabel: "O'chirish" }))) return;
    run(() => postJson(roleUrl, undefined, "DELETE"), `"${label}" roli o'chirildi`, onDeleted);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h3 className="text-lg font-bold">{label}</h3>
        {sys && sys.label !== sys.defaultLabel && <span className="text-xs text-ink-soft">({sys.defaultLabel})</span>}
        {custom && <span className="chip bg-indigo-50 text-indigo-700">Maxsus rol</span>}
        <span className="chip bg-gray-100 dark:bg-white/5 text-ink-soft">
          <Users size={12} className="mr-1" aria-hidden />
          {userCount} ta foydalanuvchi
        </span>
        {canEdit && (
          <button
            type="button"
            onClick={() => setRenaming(true)}
            className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-primary hover:bg-primary/10"
            title="Nomini o'zgartirish"
            aria-label="Nomini o'zgartirish"
          >
            <Pencil size={15} aria-hidden />
          </button>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {canEdit && differsFromDefault && (
            <button type="button" onClick={reset} disabled={busy} className="btn-soft text-sm inline-flex items-center gap-1.5">
              <RotateCcw size={14} aria-hidden /> Standartga qaytarish
            </button>
          )}
          {canEdit && custom && (
            <button type="button" onClick={remove} disabled={busy} className="btn-soft text-sm inline-flex items-center gap-1.5 !text-danger">
              <Trash2 size={14} aria-hidden /> O&apos;chirish
            </button>
          )}
        </div>
      </div>

      {locked ? (
        <p className="text-sm text-ink-soft mb-3 flex items-center gap-1.5">
          <Lock size={14} aria-hidden /> Rahbarda barcha ruxsatlar bor va ular o&apos;zgarmaydi - tizimni boshqaradigan odam doim qolishi kerak.
        </p>
      ) : custom ? (
        <p className="text-sm text-ink-soft mb-3">Maxsus rol biriktirilgan xodim faqat shu ro&apos;yxatdagi ruxsatlarni oladi.</p>
      ) : null}
      {canEdit && !locked && (
        <p className="text-xs text-ink-soft mb-3">Bo&apos;lim nomini yoki ustun sarlavhasini bossangiz - butun qator yoki ustun birdan o&apos;zgaradi.</p>
      )}

      <Matrix
        value={shown}
        onChange={canEdit && !locked ? change : undefined}
        disabled={busy}
        marks={marks}
        markTitle={(m) => (m === "added" ? "standartda yo'q" : "standartda bor edi")}
      />
      {sys && !locked && marks && marks.size > 0 && <Legend added="Standartga qo'shilgan" removed="Standartdan olib qo'yilgan" />}

      {dirty && (
        <div className="sticky bottom-3 mt-4 flex items-center gap-3 rounded-xl border border-primary/30 bg-panel shadow-lg px-4 py-3">
          <span className="text-sm">O&apos;zgarishlar saqlanmagan</span>
          <button type="button" onClick={() => setDraft(null)} disabled={busy} className="ml-auto btn-soft text-sm">
            Bekor qilish
          </button>
          <button type="button" onClick={save} disabled={busy} aria-busy={busy} className="btn-primary text-sm">
            Saqlash
          </button>
        </div>
      )}

      {renaming && (
        <RenameModal
          initial={label}
          placeholder={sys?.defaultLabel}
          onClose={() => setRenaming(false)}
          onSave={(name) =>
            sys
              ? postJson(`/api/ruxsatlar/rollar/${sys.role}/nom`, { name: name || null }, "PUT")
              : postJson(roleUrl, { label: name }, "PATCH")
          }
        />
      )}
      {Dialog}
    </div>
  );
}

function RenameModal({
  initial,
  placeholder,
  onClose,
  onSave,
}: {
  initial: string;
  placeholder?: string;
  onClose: () => void;
  onSave: (name: string) => Promise<unknown>;
}) {
  const router = useRouter();
  const nameId = useId();
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const submit = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave(name.trim());
      toast.success("Rol nomi saqlandi");
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
      busyRef.current = false;
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title="Rol nomi"
      size="sm"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty={name !== initial}
      footer={
        <>
          {error && (
            <p role="alert" className="mr-auto self-center text-sm text-danger">
              {error}
            </p>
          )}
          <button type="button" onClick={onClose} disabled={busy} className="btn-soft text-sm">
            Bekor qilish
          </button>
          <button type="submit" disabled={busy} aria-busy={busy} className="btn-primary text-sm">
            Saqlash
          </button>
        </>
      }
    >
      <label htmlFor={nameId} className="block text-[11px] font-bold text-ink-soft mb-1">
        Nomi
      </label>
      <input id={nameId} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} maxLength={40} autoFocus placeholder={placeholder} />
      {placeholder && <p className="text-[11px] text-ink-soft mt-1">{`Bo'sh qoldirilsa - "${placeholder}". Ichki ruxsatlar o'zgarmaydi.`}</p>}
    </Modal>
  );
}

function CreateRoleModal({ data, onClose, onCreated }: { data: AccessPageData; onClose: () => void; onCreated: (id: string) => void }) {
  const router = useRouter();
  const nameId = useId();
  const copyId = useId();
  const [label, setLabel] = useState("");
  const [copy, setCopy] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const submit = async () => {
    if (busyRef.current) return;
    if (label.trim().length < 2) {
      setError("Rol nomini kiriting (kamida 2 ta belgi)");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const [kind, id] = copy.split(":");
      const res = await postJson<{ id: string }>("/api/ruxsatlar/maxsus", {
        label: label.trim(),
        copyFromRole: kind === "role" ? id : null,
        copyFromCustomId: kind === "custom" ? id : null,
      });
      toast.success(`"${label.trim()}" roli yaratildi`);
      onCreated(res.id);
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
      busyRef.current = false;
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title="Yangi rol"
      size="sm"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty={label.trim() !== "" || copy !== ""}
      footer={
        <>
          {error && (
            <p role="alert" className="mr-auto self-center text-sm text-danger">
              {error}
            </p>
          )}
          <button type="button" onClick={onClose} disabled={busy} className="btn-soft text-sm">
            Bekor qilish
          </button>
          <button type="submit" disabled={busy} aria-busy={busy} className="btn-primary text-sm">
            Yaratish
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label htmlFor={nameId} className="block text-[11px] font-bold text-ink-soft mb-1">
            Nomi
          </label>
          <input id={nameId} value={label} onChange={(e) => setLabel(e.target.value)} className={inputClass} maxLength={40} autoFocus placeholder="Masalan: Katta sotuvchi" />
        </div>
        <div>
          <label htmlFor={copyId} className="block text-[11px] font-bold text-ink-soft mb-1">
            Ruxsatlar
          </label>
          <NativeSelect id={copyId} value={copy} onChange={(e) => setCopy(e.target.value)} className={inputClass}>
            <option value="">Minimal (bosh sahifa va vazifalar)</option>
            {data.roles.map((r) => (
              <option key={r.role} value={`role:${r.role}`}>
                {r.label} ruxsatlaridan nusxa
              </option>
            ))}
            {data.customRoles.map((c) => (
              <option key={c.id} value={`custom:${c.id}`}>
                {c.label} ruxsatlaridan nusxa
              </option>
            ))}
          </NativeSelect>
          <p className="text-[11px] text-ink-soft mt-1">Keyin matritsada o&apos;zgartirish mumkin</p>
        </div>
      </div>
    </Modal>
  );
}

type Guard = (proceed: () => void) => void;

function RolesTab({ data, canEdit, guard, onDirtyChange }: { data: AccessPageData; canEdit: boolean; guard: Guard; onDirtyChange: (d: boolean) => void }) {
  // Tanlangan rol URL da (?rol=SOTUVCHI yoki ?rol=<maxsus rol id>) - yangilash va havola ulashish ishlaydi
  const rolParam = useSearchParams().get("rol");
  const [selected, setSelectedState] = useState<Selected>(() => {
    if (rolParam && data.roles.some((r) => r.role === rolParam)) return { kind: "role", role: rolParam as Role };
    if (rolParam && data.customRoles.some((c) => c.id === rolParam)) return { kind: "custom", id: rolParam };
    return { kind: "role", role: "SOTUVCHI" };
  });
  const setSelected = (next: Selected) => {
    setSelectedState(next);
    const url = new URL(window.location.href);
    url.searchParams.set("rol", next.kind === "role" ? next.role : next.id);
    window.history.replaceState(null, "", url.toString());
  };
  const [creating, setCreating] = useState(false);
  const exists = selected.kind === "role" || data.customRoles.some((c) => c.id === selected.id);
  const current: Selected = exists ? selected : { kind: "role", role: "SOTUVCHI" };
  const key = current.kind === "role" ? current.role : current.id;

  const chip = (active: boolean) =>
    cn(
      "px-3 py-1.5 min-h-8 rounded-lg text-[13px] font-semibold border transition-colors inline-flex items-center gap-1.5",
      active ? "bg-inverse text-inverse-ink border-inverse" : "bg-panel border-border text-slate-600 hover:text-ink hover:border-slate-300"
    );

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-5">
        {data.roles.map((r) => {
          const active = current.kind === "role" && current.role === r.role;
          return (
            <button key={r.role} type="button" aria-pressed={active} onClick={() => !active && guard(() => setSelected({ kind: "role", role: r.role }))} className={chip(active)}>
              {r.locked && <Lock size={12} aria-hidden />}
              {r.label}
            </button>
          );
        })}
        {data.customRoles.map((c) => {
          const active = current.kind === "custom" && current.id === c.id;
          return (
            <button key={c.id} type="button" aria-pressed={active} onClick={() => !active && guard(() => setSelected({ kind: "custom", id: c.id }))} className={chip(active)}>
              <ShieldCheck size={12} aria-hidden />
              {c.label}
            </button>
          );
        })}
        {canEdit && (
          <button
            type="button"
            onClick={() => guard(() => setCreating(true))}
            className="px-3 py-1.5 min-h-8 rounded-xl text-sm font-medium border border-dashed border-primary/50 text-primary hover:bg-panel-2 inline-flex items-center gap-1"
          >
            <Plus size={14} aria-hidden /> Yangi rol
          </button>
        )}
      </div>
      <RoleEditor
        key={key}
        data={data}
        selected={current}
        canEdit={canEdit}
        onDeleted={() => setSelected({ kind: "role", role: "SOTUVCHI" })}
        onDirtyChange={onDirtyChange}
      />
      {creating && <CreateRoleModal data={data} onClose={() => setCreating(false)} onCreated={(id) => setSelected({ kind: "custom", id })} />}
    </div>
  );
}

// ── Xodim istisnolari ──────────────────────────────────────────

function UsersTab({ data, canEdit, meId }: { data: AccessPageData; canEdit: boolean; meId: string }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [, startTransition] = useTransition();
  const [q, setQ] = useState("");
  const [userId, setUserId] = useState(data.users.find((u) => u.id !== meId && !u.template.includes("*"))?.id ?? data.users[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  // Katak yuborilganda darrov o'zgaradi (optimistik); band katak - `pend`
  const [over, setOver] = useState<Record<string, boolean>>({});
  const [pend, setPend] = useState<ReadonlySet<string>>(new Set());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inflight = useRef(0);
  const failed = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const user = data.users.find((u) => u.id === userId);
  const list = data.users.filter((u) => !q || `${u.name} ${u.username}`.toLowerCase().includes(q.toLowerCase()));

  useEffect(() => () => clearTimeout(refreshTimer.current), []);

  const full = !!user && user.template.includes("*");
  const isSelf = user?.id === meId;
  const editable = canEdit && !!user && !full && !isSelf;

  const effective = new Set(user?.effective ?? []);
  const pendingPerms = new Set<string>();
  const prefix = `${userId}|`;
  for (const k of Object.keys(over)) {
    if (!k.startsWith(prefix)) continue;
    const p = k.slice(prefix.length);
    if (over[k]) effective.add(p);
    else effective.delete(p);
  }
  for (const k of pend) if (k.startsWith(prefix)) pendingPerms.add(k.slice(prefix.length));
  const marks = user && !full ? marksBetween(user.template, effective) : undefined;
  const overrideCount = marks?.size ?? 0;

  const base = `/api/ruxsatlar/xodim/${encodeURIComponent(userId)}`;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      // Shu xodimning mahalliy o'zgarishlari endi serverdan keladi
      setOver((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith(prefix))));
      router.refresh();
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };

  const apply = (changes: Map<string, boolean>) => {
    const uid = userId;
    clearTimeout(refreshTimer.current);
    const entries = [...changes].map(([p, v]) => ({ p, v, key: `${uid}|${p}`, prev: effective.has(p) }));
    setOver((o) => ({ ...o, ...Object.fromEntries(entries.map((e) => [e.key, e.v])) }));
    setPend((s) => new Set([...s, ...entries.map((e) => e.key)]));
    for (const e of entries) {
      inflight.current += 1;
      queue.current = queue.current.then(async () => {
        try {
          await postJson(`/api/ruxsatlar/xodim/${encodeURIComponent(uid)}`, { permission: e.p, granted: e.v }, "PATCH");
        } catch (err) {
          failed.current += 1;
          setOver((o) => ({ ...o, [e.key]: e.prev }));
          toast.error(`${permissionLabel(e.p)}: saqlanmadi. ${err instanceof Error ? err.message : "Xatolik"}`);
        } finally {
          setPend((s) => {
            const n = new Set(s);
            n.delete(e.key);
            return n;
          });
          inflight.current -= 1;
          if (inflight.current === 0) {
            if (failed.current === 0) toast.success("Ruxsatlar saqlandi");
            failed.current = 0;
            // Katak bosilganda sahifa yangilanmaydi - hammasi tugagach bir marta
            refreshTimer.current = setTimeout(() => startTransition(() => router.refresh()), 500);
          }
        }
      });
    }
  };

  return (
    <div className="grid md:grid-cols-[260px_1fr] gap-5">
      <div>
        <div className="relative mb-2">
          <Search size={15} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Xodim qidirish…" aria-label="Xodim qidirish" className={cn(inputClass, "pl-9")} />
        </div>
        <ul className="max-h-[60vh] overflow-y-auto space-y-1 pr-1">
          {list.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                aria-pressed={u.id === userId}
                onClick={() => setUserId(u.id)}
                className={cn(
                  "w-full text-left px-3 py-2 rounded-xl border transition",
                  u.id === userId ? "border-primary bg-primary/5" : "border-transparent hover:bg-gray-50 dark:hover:bg-white/5",
                  !u.isActive && "opacity-50"
                )}
              >
                <div className="text-sm font-semibold flex items-center gap-1.5">
                  <span className="truncate">{u.name}</span>
                  {u.overrides.length > 0 && (
                    <span className="chip bg-amber-50 text-amber-700 dark:text-amber-300 !text-[10px]" title="Shaxsiy istisnolar">
                      {u.overrides.length}
                    </span>
                  )}
                </div>
                <div className="text-xs text-ink-soft truncate">
                  {u.roleText} · @{u.username}
                </div>
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="text-sm text-ink-soft px-3 py-2">Topilmadi</li>}
        </ul>
      </div>

      {user ? (
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <h3 className="text-lg font-bold">{user.name}</h3>
            <span className="text-sm text-ink-soft">@{user.username}</span>
            {canEdit && !isSelf && (
              <label className="ml-auto flex items-center gap-2 text-sm">
                <UserCog size={15} aria-hidden className="text-ink-soft" />
                <NativeSelect
                  value={user.customRoleId ?? ""}
                  disabled={busy}
                  onChange={(e) => run(() => postJson(`${base}/rol`, { customRoleId: e.target.value || null }, "PUT"), `${user.name}: rol o'zgartirildi`)}
                  className={cn(inputClass, "w-auto py-1.5")}
                  aria-label="Rol"
                >
                  <option value="">{data.labels[user.role]} (asosiy rol)</option>
                  {data.customRoles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            )}
          </div>

          {isSelf ? (
            <p className="text-sm text-ink-soft mb-3 flex items-center gap-1.5">
              <Lock size={14} aria-hidden /> O&apos;z ruxsatlaringizni o&apos;zgartira olmaysiz.
            </p>
          ) : full ? (
            <p className="text-sm text-ink-soft mb-3 flex items-center gap-1.5">
              <Lock size={14} aria-hidden /> Bu xodimda barcha ruxsatlar bor (Rahbar).
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <p className="text-sm text-ink-soft">
                Katakni bosing - shu xodimga istisno bo&apos;ladi, darrov saqlanadi. Rol bo&apos;yicha holatga qaytarish uchun yana bosing.
              </p>
              {canEdit && overrideCount > 0 && (
                <button
                  type="button"
                  disabled={busy || pend.size > 0}
                  aria-busy={busy}
                  onClick={async () => {
                    if (
                      await confirm(`${user.name}: ${overrideCount} ta shaxsiy istisno olib tashlansinmi? Ruxsatlari yana rol bo'yicha bo'ladi.`, {
                        danger: false,
                        title: "Istisnolarni olib tashlash",
                        confirmLabel: "Olib tashlash",
                      })
                    )
                      run(() => postJson(base, undefined, "DELETE"), `${user.name}: istisnolar olib tashlandi`);
                  }}
                  className="ml-auto btn-soft text-sm inline-flex items-center gap-1.5"
                >
                  <RotateCcw size={14} aria-hidden /> Istisnolarni olib tashlash ({overrideCount})
                </button>
              )}
            </div>
          )}

          <Matrix
            value={full ? new Set(CATALOG) : effective}
            disabled={busy}
            pending={pendingPerms}
            marks={marks}
            markTitle={(m) => (m === "added" ? "shaxsan berilgan" : "shaxsan olib qo'yilgan")}
            onChange={editable ? apply : undefined}
          />
          {!full && marks && marks.size > 0 && <Legend added="Shaxsan berilgan (rolida yo'q)" removed="Shaxsan olib qo'yilgan (rolida bor)" />}
        </div>
      ) : (
        <p className="text-sm text-ink-soft">Xodim tanlang</p>
      )}
      {Dialog}
    </div>
  );
}

// ── Sahifa ─────────────────────────────────────────────────────

export default function AccessPage({ data, canEdit, meId }: { data: AccessPageData; canEdit: boolean; meId: string }) {
  const { confirm, Dialog } = useDialog();
  const [tab, setTab] = useState<"roles" | "users">("roles");
  const [dirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  const setDirty = useCallback((v: boolean) => {
    dirtyRef.current = v;
    setDirtyState(v);
  }, []);

  // Saqlanmagan tahrir bilan sahifadan chiqib ketishdan oldin brauzer so'raydi
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  const guard: Guard = async (proceed) => {
    if (dirtyRef.current) {
      const ok = await confirm("Ruxsatlardagi o'zgarishlar saqlanmagan. Tashlab yuborilsinmi?", {
        title: "Saqlanmagan o'zgarishlar",
        confirmLabel: "Tashlab yuborish",
        cancelLabel: "Qaytish",
      });
      if (!ok) return;
      setDirty(false);
    }
    proceed();
  };

  const tabCls = (on: boolean) =>
    cn(
      "px-3 py-1.5 min-h-8 rounded-lg text-[13px] font-semibold transition-colors",
      on ? "bg-inverse text-inverse-ink" : "text-slate-600 hover:text-ink hover:bg-slate-100"
    );
  const switchTab = (t: "roles" | "users") => t !== tab && guard(() => setTab(t));
  return (
    <div>
      {!canEdit && (
        <div className="panel p-4 mb-4 text-sm flex items-center gap-2 border-l-4 border-l-amber-500">
          <Lock size={15} aria-hidden className="text-amber-600" /> Ko&apos;rish rejimi: ruxsatlarni faqat rahbar o&apos;zgartira oladi.
        </div>
      )}
      <div role="tablist" aria-label="Ruxsatlar bo'limi" className="flex gap-1 mb-4">
        <button type="button" role="tab" aria-selected={tab === "roles"} onClick={() => switchTab("roles")} className={tabCls(tab === "roles")}>
          Rollar
        </button>
        <button type="button" role="tab" aria-selected={tab === "users"} onClick={() => switchTab("users")} className={tabCls(tab === "users")}>
          Xodimga alohida
        </button>
      </div>
      <section className="panel p-5">
        {tab === "roles" ? (
          <RolesTab data={data} canEdit={canEdit} guard={guard} onDirtyChange={setDirty} />
        ) : (
          <UsersTab data={data} canEdit={canEdit} meId={meId} />
        )}
      </section>
      {Dialog}
    </div>
  );
}
