"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Link2, Lock, Pencil, ShieldCheck, Unlock, UserMinus, UserPlus, UserX } from "lucide-react";
import type { Role } from "@prisma/client";
import DatePicker from "@/components/date-picker";
import MoneyInput from "@/components/money-input";
import { useDialog } from "@/components/use-dialog";
import { Overlay } from "@/components/finance/modals";
import { Field, inputClass, postJson } from "@/components/finance/ui";
import { roleLabel as codeRoleLabel } from "@/lib/labels";
import type { WorkDay } from "@/lib/staff-core";
import { ResetPasswordButton, TempPasswordModal } from "./temp-password";
import WorkScheduleField from "./work-schedule-field";
import { NativeSelect } from "@/components/select";

export interface EmployeeView {
  id: string;
  name: string;
  phone: string | null;
  phone2: string | null;
  email: string | null;
  telegram: string | null;
  address: string | null;
  notes: string | null;
  position: string | null;
  carNumber: string | null;
  baseSalary: number;
  salaryCurrency: string;
  salaryType: "FIXED" | "KPI" | "MIXED";
  kpiPercentage: number;
  startDate: string | null;
  birthDate: string | null;
  workSchedule: WorkDay[];
  active: boolean;
}

export interface AccountView {
  id: string;
  username: string;
  role: Role;
  roleText: string;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

const ASSIGNABLE: Role[] = ["SOTUVCHI", "SEX_MUDIRI", "OMBORCHI", "BUXGALTER", "HAYDOVCHI", "RAHBAR", "USER"];

/** Nusxalash tugmasi (telefon, email) */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          // brauzer ruxsat bermasa - jim
        }
      }}
      aria-label={label}
      title={label}
      className="p-1 rounded-md text-ink-soft hover:text-primary hover:bg-primary/10"
    >
      {done ? <Check size={13} className="text-success" /> : <Copy size={13} />}
    </button>
  );
}

// ── Tahrirlash ─────────────────────────────────────────────────

export function EditEmployeeButton({ employee }: { employee: EmployeeView }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-soft text-sm inline-flex items-center gap-1.5">
        <Pencil size={14} /> Tahrirlash
      </button>
      {open && <EditEmployeeModal employee={employee} onClose={() => setOpen(false)} />}
    </>
  );
}

function EditEmployeeModal({ employee, onClose }: { employee: EmployeeView; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({
    ...employee,
    phone: employee.phone ?? "",
    phone2: employee.phone2 ?? "",
    email: employee.email ?? "",
    telegram: employee.telegram ?? "",
    address: employee.address ?? "",
    notes: employee.notes ?? "",
    position: employee.position ?? "",
    carNumber: employee.carNumber ?? "",
    startDate: employee.startDate ?? "",
    birthDate: employee.birthDate ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await postJson(
        `/api/xodimlar/${encodeURIComponent(employee.id)}`,
        {
          name: v.name,
          phone: v.phone,
          phone2: v.phone2,
          email: v.email,
          telegram: v.telegram,
          address: v.address,
          notes: v.notes,
          position: v.position,
          carNumber: v.carNumber,
          baseSalary: Number(v.baseSalary) || 0,
          salaryCurrency: v.salaryCurrency,
          salaryType: v.salaryType,
          kpiPercentage: Number(v.kpiPercentage) || 0,
          startDate: v.startDate || null,
          birthDate: v.birthDate || null,
          workSchedule: v.workSchedule,
        },
        "PATCH"
      );
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
      setBusy(false);
    }
  };

  return (
    <Overlay
      title="Xodim ma'lumotlarini tahrirlash"
      onClose={onClose}
      size="max-w-2xl"
      footer={
        <div className="flex items-center justify-end gap-2">
          {error && <p className="mr-auto text-sm text-danger">{error}</p>}
          <button onClick={onClose} className="btn-soft">
            Bekor qilish
          </button>
          <button onClick={save} disabled={busy || !v.name.trim()} className="btn-primary">
            {busy ? "Saqlanmoqda..." : "Saqlash"}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <section className="grid sm:grid-cols-2 gap-3">
          <h3 className="sm:col-span-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Shaxsiy</h3>
          <Field label="F.I.Sh." className="sm:col-span-2">
            <input value={v.name} onChange={(e) => set("name", e.target.value)} className={inputClass} />
          </Field>
          <Field label="Telefon">
            <input value={v.phone} onChange={(e) => set("phone", e.target.value)} className={inputClass} placeholder="+998 90 123 45 67" />
          </Field>
          <Field label="Qo'shimcha telefon">
            <input value={v.phone2} onChange={(e) => set("phone2", e.target.value)} className={inputClass} />
          </Field>
          <Field label="Telegram username" hint="@ yoki t.me havolasi ham bo'ladi">
            <input value={v.telegram} onChange={(e) => set("telegram", e.target.value)} className={inputClass} placeholder="@username" />
          </Field>
          <Field label="Email">
            <input type="email" value={v.email} onChange={(e) => set("email", e.target.value)} className={inputClass} />
          </Field>
          <Field label="Tug'ilgan sana">
            <DatePicker value={v.birthDate} onChange={(x) => set("birthDate", x)} placeholder="Kiritilmagan" />
          </Field>
          <Field label="Yashash manzili">
            <input value={v.address} onChange={(e) => set("address", e.target.value)} className={inputClass} />
          </Field>
        </section>

        <section className="grid sm:grid-cols-2 gap-3">
          <h3 className="sm:col-span-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Ish va oylik</h3>
          <Field label="Lavozimi">
            <input value={v.position} onChange={(e) => set("position", e.target.value)} className={inputClass} placeholder="Sotuv menejeri" />
          </Field>
          <Field label="Ishga kirgan sana">
            <DatePicker value={v.startDate} onChange={(x) => set("startDate", x)} placeholder="Kiritilmagan" />
          </Field>
          <Field label="Oylik">
            <div className="flex gap-2">
              <MoneyInput value={String(v.baseSalary)} onChange={(x) => set("baseSalary", Number(x) || 0)} className={inputClass} />
              <NativeSelect value={v.salaryCurrency} onChange={(e) => set("salaryCurrency", e.target.value)} className={`${inputClass} !w-24`}>
                {["UZS", "USD", "EUR", "RUB"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </NativeSelect>
            </div>
          </Field>
          <Field label="Oylik turi">
            <div className="flex gap-2">
              <NativeSelect value={v.salaryType} onChange={(e) => set("salaryType", e.target.value as EmployeeView["salaryType"])} className={inputClass}>
                <option value="FIXED">Belgilangan</option>
                <option value="KPI">KPI</option>
                <option value="MIXED">Aralash</option>
              </NativeSelect>
              {v.salaryType !== "FIXED" && (
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={v.kpiPercentage}
                  onChange={(e) => set("kpiPercentage", Number(e.target.value))}
                  className={`${inputClass} !w-24`}
                  aria-label="KPI foizi"
                />
              )}
            </div>
          </Field>
          <Field label="Mashina raqami" hint="Haydovchi bo'lsa - logistikada o'zi to'ladi">
            <input value={v.carNumber} onChange={(e) => set("carNumber", e.target.value)} className={inputClass} />
          </Field>
          <Field label="Ish kunlari va soatlari" className="sm:col-span-2">
            <WorkScheduleField value={v.workSchedule} onChange={(x) => set("workSchedule", x)} />
          </Field>
          <Field label="Izoh" className="sm:col-span-2">
            <textarea value={v.notes} onChange={(e) => set("notes", e.target.value)} rows={3} className={inputClass} />
          </Field>
        </section>
      </div>
    </Overlay>
  );
}

// ── Ishdan bo'shatish ──────────────────────────────────────────

export function EmployeeStatusButton({ id, name, active, isSelf }: { id: string; name: string; active: boolean; isSelf: boolean }) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const run = async () => {
    const ok = await confirm(
      active
        ? `${name} ishdan bo'shatilsinmi? Tizimga kirishi bloklanadi, tarix (oylik, davomat, buyurtmalar) saqlanib qoladi.`
        : `${name} ishga qaytarilsinmi? Akkauntini alohida faollashtirish kerak bo'ladi.`,
      { danger: active }
    );
    if (!ok) return;
    try {
      await postJson(`/api/xodimlar/${encodeURIComponent(id)}/status`, { active: !active });
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    }
  };
  if (active && isSelf) return null;
  return (
    <>
      <button onClick={run} className={`btn-soft text-sm inline-flex items-center gap-1.5 ${active ? "!text-danger" : ""}`}>
        {active ? <UserX size={14} /> : <UserPlus size={14} />} {active ? "Ishdan bo'shatish" : "Ishga qaytarish"}
      </button>
      {Dialog}
    </>
  );
}

// ── Tizim akkaunti ─────────────────────────────────────────────

export function AccountPanel({
  employeeId,
  employeeName,
  account,
  canManage,
  isSelf,
  freeUsers,
  roleLabels: roleLabel = codeRoleLabel,
}: {
  employeeId: string;
  employeeName: string;
  account: AccountView | null;
  canManage: boolean;
  isSelf: boolean;
  freeUsers: { id: string; username: string; name: string }[];
  roleLabels?: Record<Role, string>;
}) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [creating, setCreating] = useState(false);
  const [linking, setLinking] = useState(false);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<Role>("SOTUVCHI");
  const [linkId, setLinkId] = useState("");
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = `/api/xodimlar/${encodeURIComponent(employeeId)}/account`;

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await postJson<{ temporaryPassword: string; user: { username: string } }>(base, { username, name: employeeName, role, isActive: true });
      setCreating(false);
      setCreated({ username: r.user.username, password: r.temporaryPassword });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };

  const link = async (userId: string | null) => {
    if (userId === null && !(await confirm("Akkaunt bu xodimdan uzilsinmi? Akkauntning o'zi o'chmaydi.", { danger: false }))) return;
    try {
      await postJson(base, { userId }, "PATCH");
      setLinking(false);
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    }
  };

  const toggleActive = async () => {
    if (!account) return;
    const block = account.isActive;
    if (block && !(await confirm(`${employeeName} tizimga kira olmasin? U darhol barcha qurilmalardan chiqariladi.`))) return;
    try {
      await postJson(`/api/users/${account.id}`, { isActive: !block }, "PATCH");
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    }
  };

  const changeRole = async (r: Role) => {
    if (!account) return;
    try {
      await postJson(`/api/users/${account.id}`, { role: r }, "PATCH");
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    }
  };

  return (
    <div className="space-y-3">
      {account ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-ink-soft">Login:</span>
            <span className="text-[13px] font-bold text-ink">{account.username}</span>
            {account.isActive ? (
              <span className="chip bg-emerald-50 text-emerald-700 dark:text-emerald-300">Faol</span>
            ) : (
              <span className="chip bg-rose-50 text-rose-700 dark:text-rose-300">Bloklangan</span>
            )}
            {account.isActive && account.mustChangePassword && (
              <span className="chip bg-amber-50 text-amber-800 dark:text-amber-300">Vaqtinchalik parol</span>
            )}
          </div>
          {canManage ? (
            <label className="flex items-center gap-2 text-sm">
              <ShieldCheck size={15} className="text-ink-soft" />
              <NativeSelect
                value={account.role}
                disabled={isSelf}
                onChange={(e) => changeRole(e.target.value as Role)}
                className={`${inputClass} !py-1.5`}
                aria-label="Rol"
              >
                {[...new Set([account.role, ...ASSIGNABLE])].map((r) => (
                  <option key={r} value={r}>
                    {roleLabel[r]}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : (
            <p className="text-sm">
              <ShieldCheck size={14} className="inline mr-1 text-ink-soft" />
              {account.roleText}
            </p>
          )}
          {canManage && (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border">
              <ResetPasswordButton userId={account.id} name={employeeName} className="btn-soft h-8 px-3 text-xs" />
              {!isSelf && (
                <button onClick={toggleActive} className={`btn-soft h-8 px-3 text-xs ${account.isActive ? "!text-danger" : ""}`}>
                  {account.isActive ? <Lock size={14} /> : <Unlock size={14} />} {account.isActive ? "Bloklash" : "Faollashtirish"}
                </button>
              )}
              {!isSelf && (
                <button onClick={() => link(null)} className="btn-soft h-8 px-3 text-xs" title="Akkauntni xodimdan uzish">
                  <UserMinus size={14} /> Uzish
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <p className="text-sm text-ink-soft">Tizimga kirish akkaunti yo&apos;q - xodim faqat ro&apos;yxatda (oylik, davomat uchun).</p>
          {canManage && !creating && !linking && (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setCreating(true)} className="btn-primary text-sm inline-flex items-center gap-1.5">
                <UserPlus size={14} /> Akkaunt ochish
              </button>
              {freeUsers.length > 0 && (
                <button onClick={() => setLinking(true)} className="btn-soft text-sm inline-flex items-center gap-1.5">
                  <Link2 size={14} /> Mavjudini bog&apos;lash
                </button>
              )}
            </div>
          )}
          {creating && (
            <div className="space-y-2 rounded-xl border border-border p-3">
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Login (masalan: sanjar)" className={inputClass} autoFocus />
              <NativeSelect value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass} aria-label="Rol">
                {ASSIGNABLE.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel[r]}
                  </option>
                ))}
              </NativeSelect>
              <p className="text-[11px] text-ink-soft">Parolni tizim yaratadi va bir marta ko&apos;rsatadi.</p>
              {error && <p className="text-sm text-danger">{error}</p>}
              <div className="flex gap-2">
                <button onClick={() => setCreating(false)} className="btn-soft text-sm flex-1">
                  Bekor
                </button>
                <button onClick={create} disabled={busy || username.trim().length < 3} className="btn-primary text-sm flex-1">
                  Ochish
                </button>
              </div>
            </div>
          )}
          {linking && (
            <div className="space-y-2 rounded-xl border border-border p-3">
              <NativeSelect value={linkId} onChange={(e) => setLinkId(e.target.value)} className={inputClass} aria-label="Akkaunt">
                <option value="">Akkauntni tanlang</option>
                {freeUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.username})
                  </option>
                ))}
              </NativeSelect>
              <div className="flex gap-2">
                <button onClick={() => setLinking(false)} className="btn-soft text-sm flex-1">
                  Bekor
                </button>
                <button onClick={() => link(linkId)} disabled={!linkId} className="btn-primary text-sm flex-1">
                  Bog&apos;lash
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {created && (
        <TempPasswordModal name={employeeName} username={created.username} password={created.password} onClose={() => setCreated(null)} />
      )}
      {Dialog}
    </div>
  );
}
