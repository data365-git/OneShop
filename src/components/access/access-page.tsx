"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Lock, Pencil, Plus, RotateCcw, Search, ShieldCheck, Trash2, UserCog, Users } from "lucide-react";
import type { Role } from "@prisma/client";
import { cn } from "@/lib/utils";
import { useDialog } from "@/components/use-dialog";
import { Overlay } from "@/components/finance/modals";
import { Field, inputClass, postJson } from "@/components/finance/ui";
import { ACCESS_ACTIONS, ACCESS_ACTION_LABELS, ACCESS_GROUPS, ALL_PERMISSIONS as CATALOG, permissionLabel } from "@/lib/permissions-core";
import type { AccessPageData } from "@/lib/permissions";
import { NativeSelect } from "@/components/select";

type Mark = "added" | "removed";

// ── Matritsa ───────────────────────────────────────────────────

function Matrix({
  value,
  onToggle,
  disabled,
  marks,
  markTitle,
}: {
  value: ReadonlySet<string>;
  onToggle?: (permission: string) => void;
  disabled?: boolean;
  marks?: ReadonlyMap<string, Mark>;
  markTitle?: (m: Mark) => string;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase bg-panel-2 border-b border-border">
            <th className="text-left px-4 py-2.5">Bo&apos;lim</th>
            {ACCESS_ACTIONS.map((a) => (
              <th key={a} className="px-3 py-2.5 text-center w-28">
                {ACCESS_ACTION_LABELS[a]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ACCESS_GROUPS.map((g) => (
            <tr key={g.key} className="border-b border-border/50 last:border-0">
              <td className="px-4 py-2 font-medium">{g.label}</td>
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
                return (
                  <td key={a} className="px-3 py-2 text-center">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      aria-label={permissionLabel(p)}
                      title={`${hint}${mark && markTitle ? ` - ${markTitle(mark)}` : ""}`}
                      disabled={disabled || !onToggle}
                      onClick={() => onToggle?.(p)}
                      className={cn(
                        "relative inline-grid place-items-center w-7 h-7 rounded-lg border-2 transition",
                        on ? "bg-primary border-primary text-white" : "bg-panel border-border text-transparent",
                        !disabled && onToggle && "hover:border-primary/60",
                        (disabled || !onToggle) && "cursor-default opacity-70",
                        mark && "ring-2 ring-offset-1 ring-offset-panel",
                        mark === "added" && "ring-emerald-500",
                        mark === "removed" && "ring-rose-500"
                      )}
                    >
                      <Check size={15} strokeWidth={3} />
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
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
}: {
  data: AccessPageData;
  selected: Selected;
  canEdit: boolean;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const sys = selected.kind === "role" ? data.roles.find((r) => r.role === selected.role) : undefined;
  const custom = selected.kind === "custom" ? data.customRoles.find((c) => c.id === selected.id) : undefined;
  const saved = sys?.permissions ?? custom?.permissions ?? [];
  const locked = !!sys?.locked;
  const [draft, setDraft] = useState<string[] | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const shown = new Set(locked ? CATALOG : (draft ?? saved));
  const dirty = draft !== null && (draft.length !== saved.length || draft.some((p) => !saved.includes(p)));
  const marks = sys && !locked ? marksBetween(sys.defaults, shown) : undefined;
  const differsFromDefault = !!marks && marks.size > 0 && !dirty;

  const label = sys?.label ?? custom?.label ?? "";
  const userCount = sys?.userCount ?? custom?.userCount ?? 0;
  const roleUrl = sys ? `/api/ruxsatlar/rollar/${sys.role}` : `/api/ruxsatlar/maxsus/${encodeURIComponent(custom?.id ?? "")}`;

  const toggle = (p: string) => {
    const cur = new Set(draft ?? saved);
    if (cur.has(p)) cur.delete(p);
    else {
      cur.add(p);
      // O'zgartirish/boshqarish ko'rishsiz ma'nosiz - ko'rish ham yoqiladi
      const read = `${p.split(".")[0]}.read`;
      if (!p.endsWith(".read") && ACCESS_GROUPS.some((g) => `${g.key}.read` === read && g.cells.read)) cur.add(read);
    }
    setDraft([...cur].sort());
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      setDraft(null);
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(() => (sys ? postJson(roleUrl, { permissions: draft }, "PUT") : postJson(roleUrl, { permissions: draft }, "PATCH")));

  const reset = async () => {
    if (await confirm(`${label} roli ruxsatlari koddagi standart holatga qaytarilsinmi?`, { danger: false })) run(() => postJson(roleUrl, undefined, "DELETE"));
  };

  const remove = async () => {
    if (!(await confirm(`"${label}" roli o'chirilsinmi?`))) return;
    setBusy(true);
    try {
      await postJson(roleUrl, undefined, "DELETE");
      onDeleted();
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h3 className="text-lg font-bold">{label}</h3>
        {sys && sys.label !== sys.defaultLabel && <span className="text-xs text-ink-soft">({sys.defaultLabel})</span>}
        {custom && <span className="chip bg-indigo-50 text-indigo-700">Maxsus rol</span>}
        <span className="chip bg-gray-100 dark:bg-white/5 text-ink-soft">
          <Users size={12} className="mr-1" />
          {userCount} ta foydalanuvchi
        </span>
        {canEdit && (
          <button onClick={() => setRenaming(true)} className="p-1.5 rounded-lg text-ink-soft hover:text-primary hover:bg-primary/10" title="Nomini o'zgartirish">
            <Pencil size={15} />
          </button>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {canEdit && differsFromDefault && (
            <button onClick={reset} disabled={busy} className="btn-soft text-sm inline-flex items-center gap-1.5">
              <RotateCcw size={14} /> Standartga qaytarish
            </button>
          )}
          {canEdit && custom && (
            <button onClick={remove} disabled={busy} className="btn-soft text-sm inline-flex items-center gap-1.5 !text-danger">
              <Trash2 size={14} /> O&apos;chirish
            </button>
          )}
        </div>
      </div>

      {locked ? (
        <p className="text-sm text-ink-soft mb-3 flex items-center gap-1.5">
          <Lock size={14} /> Rahbarda barcha ruxsatlar bor va ular o&apos;zgarmaydi - tizimni boshqaradigan odam doim qolishi kerak.
        </p>
      ) : custom ? (
        <p className="text-sm text-ink-soft mb-3">Maxsus rol biriktirilgan xodim faqat shu ro&apos;yxatdagi ruxsatlarni oladi.</p>
      ) : null}

      <Matrix value={shown} onToggle={canEdit && !locked ? toggle : undefined} disabled={busy} marks={marks} markTitle={(m) => (m === "added" ? "standartda yo'q" : "standartda bor edi")} />
      {sys && !locked && marks && marks.size > 0 && <Legend added="Standartga qo'shilgan" removed="Standartdan olib qo'yilgan" />}

      {dirty && (
        <div className="sticky bottom-3 mt-4 flex items-center gap-3 rounded-xl border border-primary/30 bg-panel shadow-lg px-4 py-3">
          <span className="text-sm">O&apos;zgarishlar saqlanmagan</span>
          <button onClick={() => setDraft(null)} disabled={busy} className="ml-auto btn-soft text-sm">
            Bekor qilish
          </button>
          <button onClick={save} disabled={busy} className="btn-primary text-sm">
            {busy ? "Saqlanmoqda..." : "Saqlash"}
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
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await onSave(name.trim());
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
      setBusy(false);
    }
  };
  return (
    <Overlay
      title="Rol nomi"
      onClose={onClose}
      size="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-soft text-sm">
            Bekor qilish
          </button>
          <button onClick={submit} disabled={busy} className="btn-primary text-sm">
            Saqlash
          </button>
        </div>
      }
    >
      <Field label="Nomi" hint={placeholder ? `Bo'sh qoldirilsa - "${placeholder}". Ichki ruxsatlar o'zgarmaydi.` : undefined}>
        <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} maxLength={40} autoFocus placeholder={placeholder} />
      </Field>
      {error && <p className="text-sm text-danger mt-2">{error}</p>}
    </Overlay>
  );
}

function CreateRoleModal({ data, onClose, onCreated }: { data: AccessPageData; onClose: () => void; onCreated: (id: string) => void }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [copy, setCopy] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const [kind, id] = copy.split(":");
      const res = await postJson<{ id: string }>("/api/ruxsatlar/maxsus", {
        label,
        copyFromRole: kind === "role" ? id : null,
        copyFromCustomId: kind === "custom" ? id : null,
      });
      onCreated(res.id);
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
      setBusy(false);
    }
  };
  return (
    <Overlay
      title="Yangi rol"
      onClose={onClose}
      size="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-soft text-sm">
            Bekor qilish
          </button>
          <button onClick={submit} disabled={busy || label.trim().length < 2} className="btn-primary text-sm">
            Yaratish
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label="Nomi">
          <input value={label} onChange={(e) => setLabel(e.target.value)} className={inputClass} maxLength={40} autoFocus placeholder="Masalan: Katta sotuvchi" />
        </Field>
        <Field label="Ruxsatlar" hint="Keyin matritsada o'zgartirish mumkin">
          <NativeSelect value={copy} onChange={(e) => setCopy(e.target.value)} className={inputClass}>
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
        </Field>
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    </Overlay>
  );
}

function RolesTab({ data, canEdit }: { data: AccessPageData; canEdit: boolean }) {
  const [selected, setSelected] = useState<Selected>({ kind: "role", role: "SOTUVCHI" });
  const [creating, setCreating] = useState(false);
  const exists = selected.kind === "role" || data.customRoles.some((c) => c.id === selected.id);
  const current: Selected = exists ? selected : { kind: "role", role: "SOTUVCHI" };
  const key = current.kind === "role" ? current.role : current.id;

  const chip = (active: boolean) =>
    cn(
      "px-3 py-1.5 rounded-lg text-[13px] font-semibold border transition-colors inline-flex items-center gap-1.5",
      active ? "bg-[#0f172a] text-white border-[#0f172a] dark:bg-slate-800 dark:text-[#0f172a] dark:border-slate-800" : "bg-panel border-border text-slate-600 hover:text-ink hover:border-slate-300"
    );

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-5">
        {data.roles.map((r) => (
          <button key={r.role} onClick={() => setSelected({ kind: "role", role: r.role })} className={chip(current.kind === "role" && current.role === r.role)}>
            {r.locked && <Lock size={12} />}
            {r.label}
          </button>
        ))}
        {data.customRoles.map((c) => (
          <button key={c.id} onClick={() => setSelected({ kind: "custom", id: c.id })} className={chip(current.kind === "custom" && current.id === c.id)}>
            <ShieldCheck size={12} />
            {c.label}
          </button>
        ))}
        {canEdit && (
          <button onClick={() => setCreating(true)} className="px-3 py-1.5 rounded-xl text-sm font-medium border border-dashed border-primary/50 text-primary hover:bg-panel-2 inline-flex items-center gap-1">
            <Plus size={14} /> Yangi rol
          </button>
        )}
      </div>
      <RoleEditor key={key} data={data} selected={current} canEdit={canEdit} onDeleted={() => setSelected({ kind: "role", role: "SOTUVCHI" })} />
      {creating && <CreateRoleModal data={data} onClose={() => setCreating(false)} onCreated={(id) => setSelected({ kind: "custom", id })} />}
    </div>
  );
}

// ── Xodim istisnolari ──────────────────────────────────────────

function UsersTab({ data, canEdit, meId }: { data: AccessPageData; canEdit: boolean; meId: string }) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [q, setQ] = useState("");
  const [userId, setUserId] = useState(data.users.find((u) => u.id !== meId && !u.template.includes("*"))?.id ?? data.users[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const user = data.users.find((u) => u.id === userId);
  const list = data.users.filter((u) => !q || `${u.name} ${u.username}`.toLowerCase().includes(q.toLowerCase()));

  const full = !!user && user.template.includes("*");
  const isSelf = user?.id === meId;
  const editable = canEdit && !!user && !full && !isSelf;
  const effective = new Set(user?.effective ?? []);
  const marks = user && !full ? marksBetween(user.template, effective) : undefined;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };
  const base = `/api/ruxsatlar/xodim/${encodeURIComponent(userId)}`;

  return (
    <div className="grid md:grid-cols-[260px_1fr] gap-5">
      <div>
        <div className="relative mb-2">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Xodim qidirish..." className={cn(inputClass, "pl-9")} />
        </div>
        <ul className="max-h-[60vh] overflow-y-auto space-y-1 pr-1">
          {list.map((u) => (
            <li key={u.id}>
              <button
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
                <UserCog size={15} className="text-ink-soft" />
                <NativeSelect
                  value={user.customRoleId ?? ""}
                  disabled={busy}
                  onChange={(e) => run(() => postJson(`${base}/rol`, { customRoleId: e.target.value || null }, "PUT"))}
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
              <Lock size={14} /> O&apos;z ruxsatlaringizni o&apos;zgartira olmaysiz.
            </p>
          ) : full ? (
            <p className="text-sm text-ink-soft mb-3 flex items-center gap-1.5">
              <Lock size={14} /> Bu xodimda barcha ruxsatlar bor (Rahbar).
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <p className="text-sm text-ink-soft">
                Katakni bosing - shu xodimga istisno bo&apos;ladi. Rol bo&apos;yicha holatga qaytarish uchun yana bosing.
              </p>
              {canEdit && user.overrides.length > 0 && (
                <button
                  disabled={busy}
                  onClick={async () => {
                    if (await confirm(`${user.name}: barcha shaxsiy istisnolar olib tashlansinmi? Ruxsatlari yana rol bo'yicha bo'ladi.`, { danger: false }))
                      run(() => postJson(base, undefined, "DELETE"));
                  }}
                  className="ml-auto btn-soft text-sm inline-flex items-center gap-1.5"
                >
                  <RotateCcw size={14} /> Istisnolarni olib tashlash ({user.overrides.length})
                </button>
              )}
            </div>
          )}

          <Matrix
            value={full ? new Set(CATALOG) : effective}
            disabled={busy}
            marks={marks}
            markTitle={(m) => (m === "added" ? "shaxsan berilgan" : "shaxsan olib qo'yilgan")}
            onToggle={editable ? (p) => run(() => postJson(base, { permission: p, granted: !effective.has(p) }, "PATCH")) : undefined}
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
  const [tab, setTab] = useState<"roles" | "users">("roles");
  const tabCls = (on: boolean) =>
    cn(
      "px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors",
      on ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]" : "text-slate-600 hover:text-ink hover:bg-slate-100"
    );
  return (
    <div>
      {!canEdit && (
        <div className="panel p-4 mb-4 text-sm flex items-center gap-2 border-l-4 border-l-amber-500">
          <Lock size={15} className="text-amber-600" /> Ko&apos;rish rejimi: ruxsatlarni faqat rahbar o&apos;zgartira oladi.
        </div>
      )}
      <div className="flex gap-1 mb-4">
        <button onClick={() => setTab("roles")} className={tabCls(tab === "roles")}>
          Rollar
        </button>
        <button onClick={() => setTab("users")} className={tabCls(tab === "users")}>
          Xodimga alohida
        </button>
      </div>
      <section className="panel p-5">{tab === "roles" ? <RolesTab data={data} canEdit={canEdit} /> : <UsersTab data={data} canEdit={canEdit} meId={meId} />}</section>
    </div>
  );
}
