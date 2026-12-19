"use client";
import type { ReactNode } from "react";
import { RequiredMark } from "@/components/field";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Role } from "@prisma/client";
import { Plus, Pencil, Trash2, ShieldCheck, Ban, CheckCircle2 } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import Modal from "@/components/modal";
import EmptyState from "@/components/empty-state";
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
  /** Xodim kartochkasi (/xodimlar/[id]) - bog'langan bo'lsa */
  employeeId?: string | null;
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

const FIELD = "w-full px-3 py-2 rounded-xl border border-border bg-panel text-[13px] outline-none focus:border-primary";

/** Server javobini xavfsiz o'qiydi: tarmoq/sessiya xatosida ham tushunarli xabar */
async function callApi(url: string, init: RequestInit): Promise<{ ok: boolean; data?: Record<string, unknown>; message?: string }> {
  try {
    const res = await fetch(url, init);
    const d = await res.json().catch(() => null);
    if (!d) return { ok: false, message: res.status === 401 ? "Sessiya tugagan - qaytadan kiring" : "Serverdan noto'g'ri javob keldi" };
    if (!d.ok) return { ok: false, message: d.error?.message ?? "Xatolik yuz berdi" };
    return { ok: true, data: d.data };
  } catch {
    return { ok: false, message: "Tarmoq xatosi - aloqani tekshirib qaytadan urinib ko'ring" };
  }
}

export default function UsersManager({
  users,
  meId,
  roleLabel,
  header,
  extra,
  canWrite = false,
  toolbar,
  pagination,
  filtersActive = false,
}: {
  users: UserRow[];
  meId: string;
  roleLabel: Record<Role, string>;
  /** Karta sarlavhasi (chapda) - «Yangi ...» tugmasi shu qatorga tushadi */
  header?: ReactNode;
  extra?: ReactNode;
  /** settings.write bo'lmasa - faqat ko'rish */
  canWrite?: boolean;
  /** Qidiruv + filtr paneli (server sahifa beradi) */
  toolbar?: ReactNode;
  pagination?: ReactNode;
  filtersActive?: boolean;
}) {
  const router = useRouter();
  const [created, setCreated] = useState<{ name: string; username: string; password: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { confirm, Dialog } = useDialog();
  const savingRef = useRef(false);
  const [initialDraft, setInitialDraft] = useState("");

  async function handleDelete(u: UserRow) {
    const ok = await confirm(
      `"${u.name}" (${u.username}) foydalanuvchisi butunlay o'chiriladi va tizimga kira olmaydi. Bu amalni qaytarib bo'lmaydi. Agar uning buyurtma yoki to'lovlari bo'lsa, o'chirib bo'lmaydi - uni bloklang.`,
      { title: "Foydalanuvchini o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    setBusyId(u.id);
    const r = await callApi(`/api/users/${u.id}`, { method: "DELETE" });
    setBusyId(null);
    if (!r.ok) return toast.error(r.message ?? "Xatolik yuz berdi");
    toast.success(`"${u.name}" o'chirildi`);
    router.refresh();
  }

  async function toggleActive(u: UserRow) {
    const block = u.isActive;
    const ok = await confirm(
      block
        ? `"${u.name}" bloklanadi: u tizimga kira olmaydi va ochiq sessiyalari darhol yopiladi. Yozuvlari (buyurtma, to'lov) saqlanib qoladi. Keyin qayta faollashtirish mumkin.`
        : `"${u.name}" qayta faollashtiriladi va tizimga kira oladi.`,
      { title: block ? "Foydalanuvchini bloklash" : "Foydalanuvchini faollashtirish", confirmLabel: block ? "Bloklash" : "Faollashtirish", danger: block }
    );
    if (!ok) return;
    setBusyId(u.id);
    const r = await callApi(`/api/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !block }),
    });
    setBusyId(null);
    if (!r.ok) return toast.error(r.message ?? "Xatolik yuz berdi");
    toast.success(block ? `"${u.name}" bloklandi` : `"${u.name}" faollashtirildi`);
    router.refresh();
  }

  const openDraft = (d: Draft) => {
    setInitialDraft(JSON.stringify(d));
    setErr(null);
    setDraft(d);
  };

  async function save() {
    if (!draft || savingRef.current) return;
    if (!draft.username.trim()) return setErr("Foydalanuvchi nomini kiriting");
    if (!draft.name.trim()) return setErr("Ismini kiriting");
    savingRef.current = true;
    setSaving(true);
    setErr(null);
    const r = await callApi(draft.id ? `/api/users/${draft.id}` : "/api/users", {
      method: draft.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    savingRef.current = false;
    setSaving(false);
    if (!r.ok) return setErr(r.message ?? "Xato");
    toast.success(draft.id ? `"${draft.name}" saqlandi` : `"${draft.name}" qo'shildi`);
    const temp = (r.data as { temporaryPassword?: string } | undefined)?.temporaryPassword;
    if (temp) setCreated({ name: draft.name, username: draft.username, password: temp });
    setDraft(null);
    router.refresh();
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
          {canWrite && (
            <button type="button" onClick={() => openDraft({ ...EMPTY })} className="btn-soft h-8 px-3 text-xs">
              <Plus size={14} aria-hidden /> Yangi foydalanuvchi
            </button>
          )}
        </div>
      </header>

      {toolbar}

      {users.length === 0 ? (
        <EmptyState
          title={filtersActive ? "Filtr bo'yicha hech narsa topilmadi" : "Foydalanuvchilar yo'q"}
          action={
            filtersActive ? (
              <Link href="/sozlamalar" className="btn-soft">
                Filtrni tozalash
              </Link>
            ) : canWrite ? (
              <button type="button" onClick={() => openDraft({ ...EMPTY })} className="btn-primary">
                <Plus size={15} aria-hidden /> Yangi foydalanuvchi
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-page-table="users">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left py-2 pl-2">Login</th>
                <th className="text-left py-2">Ismi</th>
                <th className="text-left py-2">Rol</th>
                <th className="text-center py-2">Holat</th>
                <th className="text-left py-2 hidden md:table-cell">Oxirgi kirish</th>
                {canWrite && <th className="text-right py-2 pr-2" data-noexport>Amal</th>}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-border/50 hover:bg-panel-2">
                  <td className="py-2 pl-2 text-ink-soft">{u.username}</td>
                  <td className="py-2 font-semibold">
                    {u.employeeId ? (
                      <Link href={`/xodimlar/${u.employeeId}`} className="hover:text-primary hover:underline" title="Xodim kartochkasi">
                        {u.name}
                      </Link>
                    ) : (
                      u.name
                    )}
                  </td>
                  <td className="py-2">
                    <span className="chip bg-slate-100 text-slate-700">
                      <ShieldCheck size={11} aria-hidden />
                      <span className="ml-1">{u.customRoleLabel ?? roleLabel[u.role]}</span>
                    </span>
                  </td>
                  <td className="py-2 text-center">
                    {u.isActive ? (
                      <span className="chip bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30">Faol</span>
                    ) : (
                      <span className="chip bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30">Bloklangan</span>
                    )}
                    {u.isActive && u.mustChangePassword && (
                      <span className="chip bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30 mt-1" title="Hali vaqtinchalik parol bilan">
                        Vaqtinchalik parol
                      </span>
                    )}
                  </td>
                  <td className="py-2 text-xs text-ink-soft hidden md:table-cell whitespace-nowrap">
                    {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "Kirmagan"}
                  </td>
                  {canWrite && (
                    <td className="py-2 pr-2 text-right whitespace-nowrap" data-noexport>
                      <ResetPasswordButton
                        userId={u.id}
                        name={u.name}
                        label=""
                        className="size-8 rounded-lg hover:bg-panel-2 text-ink-soft inline-grid place-items-center"
                      />
                      <button
                        type="button"
                        onClick={() => openDraft({ id: u.id, username: u.username, name: u.name, role: u.role, isActive: u.isActive })}
                        className="size-8 inline-grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft hover:text-ink"
                        title="Tahrirlash"
                        aria-label={`${u.name}: tahrirlash`}
                      >
                        <Pencil size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleActive(u)}
                        disabled={busyId === u.id || u.id === meId}
                        aria-busy={busyId === u.id}
                        className="size-8 inline-grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft hover:text-ink disabled:opacity-40"
                        title={u.id === meId ? "O'zingizni bloklay olmaysiz" : u.isActive ? "Bloklash" : "Faollashtirish"}
                        aria-label={`${u.name}: ${u.isActive ? "bloklash" : "faollashtirish"}`}
                      >
                        {u.isActive ? <Ban size={14} aria-hidden /> : <CheckCircle2 size={14} aria-hidden />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(u)}
                        disabled={busyId === u.id || u.id === meId}
                        aria-busy={busyId === u.id}
                        className="size-8 inline-grid place-items-center rounded-lg hover:bg-panel-2 text-danger disabled:opacity-40 ml-1"
                        title={u.id === meId ? "O'zingizni o'chira olmaysiz" : "O'chirish"}
                        aria-label={`${u.name}: o'chirish`}
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pagination}

      <Modal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Foydalanuvchini tahrirlash" : "Yangi foydalanuvchi"}
        size="sm"
        onSubmit={save}
        busy={saving}
        dirty={!!draft && JSON.stringify(draft) !== initialDraft}
        footer={
          <>
            {err && (
              <p role="alert" className="mr-auto self-center text-sm text-danger">
                {err}
              </p>
            )}
            <button type="button" onClick={() => setDraft(null)} disabled={saving} className="btn-soft">
              Bekor
            </button>
            <button type="submit" disabled={saving} aria-busy={saving} className="btn-primary">
              Saqlash
            </button>
          </>
        }
      >
        {draft && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1">
                <span className="text-xs font-semibold text-ink-soft">Login<RequiredMark /></span>
                <input
                  value={draft.username}
                  onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                  placeholder="masalan: buxgalter_1"
                  className={FIELD}
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="grid gap-1">
                <span className="text-xs font-semibold text-ink-soft">Ismi<RequiredMark /></span>
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="To'liq ismi" className={FIELD} />
              </label>
            </div>
            <div className="grid gap-1">
              <span id="user-role-label" className="text-xs font-semibold text-ink-soft">Rol</span>
              <Select
                aria-label="Rol"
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
                onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                className="accent-primary size-4"
              />
              <span className="text-sm">Faol (belgi olib tashlansa, xodim tizimga kira olmaydi)</span>
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
}
