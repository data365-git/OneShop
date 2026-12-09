"use client";
import type { ReactNode } from "react";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Role } from "@prisma/client";
import { Plus, Pencil, Trash2, X, ShieldCheck } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import Select from "@/components/select";
import { ResetPasswordButton, TempPasswordModal } from "@/components/staff/temp-password";
import { fmtDateTime } from "@/components/tasks/task-ui";

interface UserRow {
  id: string;
  username: string;
  name: string;
  role: Role;
  customRoleLabel: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}
interface Draft {
  id?: string;
  username: string;
  name: string;
  role: Role;
  isActive: boolean;
}

const ROLES: Role[] = [
  "RAHBAR",
  "SOTUVCHI",
  "SEX_MUDIRI",
  "OMBORCHI",
  "BUXGALTER",
  "TAMINOTCHI",
  "MIJOZ",
  "HAYDOVCHI",
  "USER",
];

const EMPTY: Draft = {
  username: "",
  name: "",
  role: "SOTUVCHI",
  isActive: true,
};

export default function UsersManager({
  users,
  meId,
  roleLabel,
  header,
  extra,
}: {
  users: UserRow[];
  meId: string;
  roleLabel: Record<Role, string>;
  /** Karta sarlavhasi (chapda) - «Yangi ...» tugmasi shu qatorga tushadi */
  header?: ReactNode;
  extra?: ReactNode;
}) {
  const router = useRouter();
  const [created, setCreated] = useState<{ name: string; username: string; password: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const { confirm, alert, Dialog } = useDialog();

  async function handleDelete(u: UserRow) {
    const ok = await confirm(
      `"${u.name}" (${u.username}) foydalanuvchisini butunlay o'chirmoqchimisiz? Bu amalni qaytarib bo'lmaydi.`,
      { danger: true }
    );
    if (!ok) return;
    setDeletingId(u.id);
    try {
      const res = await fetch(`/api/users/${u.id}`, { method: "DELETE" });
      const d = await res.json();
      if (!d.ok) {
        alert(d.error?.message ?? "Xatolik yuz berdi");
        return;
      }
      router.refresh();
    } finally {
      setDeletingId(null);
    }
  }

  async function save() {
    if (!draft) return;
    if (!draft.username.trim()) return setErr("Foydalanuvchi nomi kerak");
    if (!draft.name.trim()) return setErr("Ismi kerak");
    setSaving(true);
    setErr(null);
    try {
      const res = draft.id
        ? await fetch(`/api/users/${draft.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(draft),
          })
        : await fetch("/api/users", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(draft),
          });
      const d = await res.json();
      if (!d.ok) return setErr(d.error?.message ?? "Xato");
      if (d.data?.temporaryPassword) {
        setCreated({ name: draft.name, username: draft.username, password: d.data.temporaryPassword });
      }
      setDraft(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {Dialog}
      {created && (
        <TempPasswordModal name={created.name} username={created.username} password={created.password} onClose={() => setCreated(null)} />
      )}
      <header className="flex items-center gap-2 mb-4 flex-wrap">
        {header}
        <div className="ml-auto flex items-center gap-2">
          {extra}
          <button
          onClick={() => setDraft({ ...EMPTY })}
          className="btn-soft h-8 px-3 text-xs"
        >
          <Plus size={14} /> Yangi foydalanuvchi
        </button>
        </div>
      </header>

      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
            <th className="text-left py-2">Login</th>
            <th className="text-left py-2">Ismi</th>
            <th className="text-left py-2">Rol</th>
            <th className="text-center py-2">Holat</th>
            <th className="text-left py-2 hidden md:table-cell">Oxirgi kirish</th>
            <th className="text-right py-2">Amal</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className="border-b border-border/50">
              <td className="py-2 text-ink-soft">{u.username}</td>
              <td className="py-2 font-semibold">{u.name}</td>
              <td className="py-2">
                <span className="chip bg-slate-100 text-slate-700">
                  <ShieldCheck size={11} />
                  <span className="ml-1">
                    {u.customRoleLabel ?? roleLabel[u.role]}
                  </span>
                </span>
              </td>
              <td className="py-2 text-center">
                {u.isActive ? (
                  <span className="chip bg-emerald-100 text-emerald-700">Faol</span>
                ) : (
                  <span className="chip bg-rose-100 text-rose-700">Bloklangan</span>
                )}
                {u.isActive && u.mustChangePassword && (
                  <span className="chip bg-amber-100 text-amber-800 mt-1" title="Hali vaqtinchalik parol bilan">Vaqtinchalik parol</span>
                )}
              </td>
              <td className="py-2 text-xs text-ink-soft hidden md:table-cell whitespace-nowrap">
                {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "Kirmagan"}
              </td>
              <td className="py-2 text-right whitespace-nowrap">
                <ResetPasswordButton
                  userId={u.id}
                  name={u.name}
                  label=""
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft inline-flex"
                />
                <button
                  onClick={() =>
                    setDraft({
                      id: u.id,
                      username: u.username,
                      name: u.name,
                      role: u.role,
                      isActive: u.isActive,
                    })
                  }
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft hover:text-ink"
                  title="Tahrirlash"
                >
                  <Pencil size={14} />
                </button>
                <button
                  onClick={() => handleDelete(u)}
                  disabled={deletingId === u.id || u.id === meId}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-danger disabled:opacity-50"
                  title="O'chirish"
                >
                  <Trash2 size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {draft && (
        <div className="fixed inset-0 z-50 bg-[#0f172a]/60 backdrop-blur-xs grid place-items-center p-4">
          <div className="bg-panel rounded-2xl w-full max-w-md p-6 shadow-2xl animate-fadeIn">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-lg">
                {draft.id ? "Foydalanuvchini tahrirlash" : "Yangi foydalanuvchi"}
              </h3>
              <button
                onClick={() => setDraft(null)}
                className="p-1 rounded-lg hover:bg-gray-100"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1">
                <span className="text-xs font-semibold text-ink-soft">Login</span>
                <input
                  value={draft.username}
                  onChange={(e) =>
                    setDraft({ ...draft, username: e.target.value })
                  }
                  placeholder="masalan: buxgalter_1"
                  className="px-3 py-2 rounded-xl border border-border bg-panel"
                  autoFocus
                />
                </label>
                <label className="grid gap-1">
                <span className="text-xs font-semibold text-ink-soft">Ismi</span>
                <input
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="To'liq ismi"
                  className="px-3 py-2 rounded-xl border border-border bg-panel"
                />
                </label>
              </div>
              <div className="grid gap-1">
              <span className="text-xs font-semibold text-ink-soft">Rol</span>
              <Select
                value={draft.role}
                onChange={(v) => setDraft({ ...draft, role: v as Role })}
                options={ROLES.map((r) => ({ value: r, label: roleLabel[r] }))}
              />
              </div>
              {!draft.id && (
                <p className="text-xs text-ink-soft">
                  Parolni tizim o&apos;zi yaratadi va saqlagandan keyin bir marta ko&apos;rsatadi. Xodim birinchi kirishda o&apos;z parolini qo&apos;yadi.
                </p>
              )}
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={draft.id === meId}
                  checked={draft.isActive}
                  onChange={(e) =>
                    setDraft({ ...draft, isActive: e.target.checked })
                  }
                />
                <span className="text-sm">Faol (belgi olib tashlansa, xodim tizimga kira olmaydi)</span>
              </label>
              {err && (
                <div className="p-2 rounded-lg bg-danger-light/30 text-danger text-sm">
                  {err}
                </div>
              )}
              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => setDraft(null)}
                  className="flex-1 py-2 rounded-xl border border-border text-sm font-semibold"
                >
                  Bekor
                </button>
                <button
                  onClick={save}
                  disabled={saving}
                  className="flex-1 py-2 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? "..." : "Saqlash"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
