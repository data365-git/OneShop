"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Link2, Lock, Pencil, ShieldCheck, Trash2, Unlock, UserMinus, UserPlus, UserX } from "lucide-react";
import type { Role } from "@prisma/client";
import DatePicker from "@/components/date-picker";
import PhoneInput from "@/components/phone-input";
import MoneyInput from "@/components/money-input";
import { useDialog } from "@/components/use-dialog";
import Modal from "@/components/modal";
import { toast } from "@/components/toast";
import { startNavProgress } from "@/components/nav-progress";
import { inputClass, postJson } from "@/components/finance/ui";
import { FormField as Field } from "./form-field";
import { roleLabel as codeRoleLabel } from "@/lib/labels";
import type { WorkDay } from "@/lib/staff-core";
import { ResetPasswordButton, TempPasswordModal } from "./temp-password";
import WorkScheduleField from "./work-schedule-field";
import { NativeSelect } from "@/components/select";
import RowMenu, { type RowMenuItem } from "@/components/finance/row-menu";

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
      className="size-8 grid place-items-center rounded-md text-ink-soft hover:text-primary hover:bg-primary/10"
    >
      {done ? <Check size={13} className="text-success" aria-hidden /> : <Copy size={13} aria-hidden />}
    </button>
  );
}

// ── Tahrirlash ─────────────────────────────────────────────────

export function EditEmployeeButton({ employee }: { employee: EmployeeView }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-soft text-sm inline-flex items-center gap-1.5">
        <Pencil size={14} aria-hidden /> Tahrirlash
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
  const [initial] = useState(() => JSON.stringify(v));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));

  const save = async () => {
    if (busyRef.current) return;
    if (!v.name.trim()) {
      setError("F.I.Sh. ni kiriting");
      return;
    }
    busyRef.current = true;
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
      toast.success(`${v.name.trim()}: ma'lumotlar saqlandi`);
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
      title="Xodim ma'lumotlarini tahrirlash"
      size="lg"
      onClose={onClose}
      onSubmit={save}
      busy={busy}
      dirty={JSON.stringify(v) !== initial}
      footer={
        <>
          {error && (
            <p role="alert" className="mr-auto self-center text-sm text-danger">
              {error}
            </p>
          )}
          <button type="button" onClick={onClose} disabled={busy} className="btn-soft">
            Bekor qilish
          </button>
          <button type="submit" disabled={busy} aria-busy={busy} className="btn-primary">
            Saqlash
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <section className="grid sm:grid-cols-2 gap-3">
          <h3 className="sm:col-span-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Shaxsiy</h3>
          <Field label="F.I.Sh." required className="sm:col-span-2">
            <input value={v.name} autoComplete="off" onChange={(e) => set("name", e.target.value)} className={inputClass} />
          </Field>
          <Field label="Telefon">
            <PhoneInput value={v.phone} onChange={(x) => set("phone", x)} className={inputClass} />
          </Field>
          <Field label="Qo'shimcha telefon">
            <PhoneInput value={v.phone2} onChange={(x) => set("phone2", x)} className={inputClass} placeholder="Ixtiyoriy" />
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
            <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
              <MoneyInput
                ariaLabel="Oylik summasi"
                value={String(v.baseSalary)}
                onChange={(x) => set("baseSalary", Number(x) || 0)}
                className={inputClass}
                decimals={v.salaryCurrency !== "UZS"}
              />
              <NativeSelect value={v.salaryCurrency} onChange={(e) => set("salaryCurrency", e.target.value)} className={inputClass} aria-label="Oylik valyutasi">
                {["UZS", "USD", "EUR", "RUB"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </NativeSelect>
            </div>
          </Field>
          <Field label="Oylik turi">
            <div className={v.salaryType !== "FIXED" ? "grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2" : ""}>
              <NativeSelect value={v.salaryType} onChange={(e) => set("salaryType", e.target.value as EmployeeView["salaryType"])} className={inputClass}>
                <option value="FIXED">Belgilangan</option>
                <option value="KPI">KPI</option>
                <option value="MIXED">Aralash</option>
              </NativeSelect>
              {v.salaryType !== "FIXED" && (
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  value={v.kpiPercentage}
                  onChange={(e) => set("kpiPercentage", Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                  className={inputClass}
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
    </Modal>
  );
}

// ── Boshqa amallar (Ishdan bo'shatish / O'chirish) ──────────────

/** «⋯» menyu: xavfli amallar asosiy tugmalardan ajratilgan. O'chirish tarixi bor xodimda o'chirilgan holda turadi. */
export function EmployeeMoreMenu({
  id,
  name,
  active,
  isSelf,
  hasHistory,
}: {
  id: string;
  name: string;
  active: boolean;
  isSelf: boolean;
  hasHistory: boolean;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const busyRef = useRef(false);

  const toggleStatus = async () => {
    const ok = await confirm(
      active
        ? `${name} ishdan bo'shatilsinmi? Tizimga kirishi bloklanadi, tarix (oylik, davomat, buyurtmalar) saqlanib qoladi.`
        : `${name} ishga qaytarilsinmi? Akkauntini alohida faollashtirish kerak bo'ladi.`,
      { danger: active, title: active ? "Ishdan bo'shatish" : "Ishga qaytarish", confirmLabel: active ? "Bo'shatish" : "Qaytarish" }
    );
    if (!ok || busyRef.current) return;
    busyRef.current = true;
    try {
      await postJson(`/api/xodimlar/${encodeURIComponent(id)}/status`, { active: !active });
      toast.success(active ? `${name} ishdan bo'shatildi` : `${name} ishga qaytarildi`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    } finally {
      busyRef.current = false;
    }
  };

  const remove = async () => {
    if (hasHistory) return;
    const ok = await confirm(`${name} o'chirilsinmi? Xodim ro'yxatdan yo'qoladi. Bu xato qo'shilgan xodim uchun; tarixi bo'lmaganidan o'chirishga ruxsat.`, {
      title: "Xodimni o'chirish",
      confirmLabel: "O'chirish",
      danger: true,
    });
    if (!ok || busyRef.current) return;
    busyRef.current = true;
    try {
      await postJson(`/api/xodimlar/${encodeURIComponent(id)}`, undefined, "DELETE");
      toast.success(`${name} o'chirildi`);
      startNavProgress();
      router.push("/xodimlar");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
      busyRef.current = false;
    }
  };

  const items: RowMenuItem[] = [
    {
      label: active ? "Ishdan bo'shatish" : "Ishga qaytarish",
      icon: active ? <UserX size={14} aria-hidden /> : <UserPlus size={14} aria-hidden />,
      onClick: () => void toggleStatus(),
      danger: active,
      hidden: active && isSelf,
    },
    {
      label: hasHistory ? "O'chirish (tarixi bor)" : "O'chirish",
      icon: <Trash2 size={14} aria-hidden />,
      onClick: () => void remove(),
      danger: true,
      disabled: hasHistory,
      hidden: isSelf,
    },
  ];

  return (
    <>
      <RowMenu items={items} label={name} />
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
  employeeActive = true,
  roleLabels: roleLabel = codeRoleLabel,
}: {
  employeeId: string;
  employeeName: string;
  account: AccountView | null;
  canManage: boolean;
  /** Xodim ishlayaptimi (qayta ishga olingandan keyin bloklangan akkaunt haqida eslatish uchun) */
  employeeActive?: boolean;
  isSelf: boolean;
  freeUsers: { id: string; username: string; name: string }[];
  roleLabels?: Record<Role, string>;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [creating, setCreating] = useState(false);
  const [linking, setLinking] = useState(false);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<Role>("SOTUVCHI");
  const [linkId, setLinkId] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [newLogin, setNewLogin] = useState("");
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = `/api/xodimlar/${encodeURIComponent(employeeId)}/account`;

  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : "Xatolik");

  const create = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await postJson<{ temporaryPassword: string; user: { username: string } }>(base, { username, name: employeeName, role, isActive: true });
      setCreating(false);
      setCreated({ username: r.user.username, password: r.temporaryPassword });
      toast.success(`Akkaunt ochildi: ${r.user.username}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };

  const link = async (userId: string | null) => {
    if (userId === null && !(await confirm("Akkaunt bu xodimdan uzilsinmi? Akkauntning o'zi o'chmaydi.", { danger: false, title: "Akkauntni ajratish", confirmLabel: "Ajratish" }))) return;
    try {
      await postJson(base, { userId }, "PATCH");
      setLinking(false);
      toast.success(userId === null ? "Akkaunt xodimdan ajratildi" : "Akkaunt bog'landi");
      router.refresh();
    } catch (e) {
      fail(e);
    }
  };

  const toggleActive = async () => {
    if (!account) return;
    const block = account.isActive;
    if (block && !(await confirm(`${employeeName} tizimga kira olmasin? U darhol barcha qurilmalardan chiqariladi.`, { title: "Akkauntni bloklash", confirmLabel: "Bloklash" }))) return;
    try {
      await postJson(`/api/users/${account.id}`, { isActive: !block }, "PATCH");
      toast.success(block ? `${employeeName}: akkaunt bloklandi` : `${employeeName}: akkaunt faollashtirildi`);
      router.refresh();
    } catch (e) {
      fail(e);
    }
  };

  const changeRole = async (r: Role) => {
    if (!account || r === account.role) return;
    const ok = await confirm(
      `${employeeName} roli "${roleLabel[account.role]}" dan "${roleLabel[r]}" ga o'zgartirilsinmi? Tizimdagi huquqlari darhol o'zgaradi.`,
      { title: "Rolni o'zgartirish", confirmLabel: "O'zgartirish", danger: false }
    );
    if (!ok) return; // tanlov props'dan o'qiladi - bekor qilinsa eski rolga qaytadi
    try {
      await postJson(`/api/users/${account.id}`, { role: r }, "PATCH");
      toast.success(`${employeeName}: rol o'zgartirildi`);
      router.refresh();
    } catch (e) {
      fail(e);
    }
  };

  const renameLogin = async () => {
    if (!account) return;
    const next = newLogin.trim();
    if (next === account.username) return setRenaming(false);
    const ok = await confirm(`Login "${account.username}" dan "${next}" ga o'zgartirilsinmi? Xodim keyingi kirishda yangi loginni yozadi.`, {
      title: "Loginni o'zgartirish",
      confirmLabel: "O'zgartirish",
      danger: false,
    });
    if (!ok) return;
    try {
      await postJson(`/api/users/${account.id}`, { username: next }, "PATCH");
      setRenaming(false);
      toast.success(`Login o'zgartirildi: ${next}`);
      router.refresh();
    } catch (e) {
      fail(e);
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
              <span className="chip bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30">Faol</span>
            ) : (
              <span className="chip bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30">Bloklangan</span>
            )}
            {account.isActive && account.mustChangePassword && (
              <span className="chip bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">Vaqtinchalik parol</span>
            )}
          </div>
          {employeeActive && !account.isActive && (
            <div className="alert-strip is-danger text-xs py-2">
              Xodim ishga qaytarildi, lekin akkaunti hali bloklangan - tizimga kira olmaydi.
              {canManage && (
                <button type="button" onClick={toggleActive} className="ml-2 font-bold underline">
                  Faollashtirish
                </button>
              )}
            </div>
          )}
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
          {renaming && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (newLogin.trim().length >= 3) void renameLogin();
              }}
            >
              <input value={newLogin} onChange={(e) => setNewLogin(e.target.value)} className={inputClass} placeholder="Yangi login" autoFocus autoComplete="off" spellCheck={false} aria-label="Yangi login" />
              <button type="button" onClick={() => setRenaming(false)} className="btn-soft text-sm">
                Bekor
              </button>
              <button type="submit" disabled={newLogin.trim().length < 3} className="btn-primary text-sm">
                Saqlash
              </button>
            </form>
          )}
          {canManage && (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border">
              <ResetPasswordButton userId={account.id} name={employeeName} className="btn-soft h-8 px-3 text-xs" />
              <button
                type="button"
                onClick={() => {
                  setNewLogin(account.username);
                  setRenaming(true);
                }}
                className="btn-soft h-8 px-3 text-xs"
              >
                <KeyRound size={14} aria-hidden /> Loginni o&apos;zgartirish
              </button>
              {!isSelf && (
                <button type="button" onClick={toggleActive} className={`btn-soft h-8 px-3 text-xs ${account.isActive ? "!text-danger" : ""}`}>
                  {account.isActive ? <Lock size={14} aria-hidden /> : <Unlock size={14} aria-hidden />} {account.isActive ? "Bloklash" : "Faollashtirish"}
                </button>
              )}
              {!isSelf && (
                <button type="button" onClick={() => link(null)} className="btn-soft h-8 px-3 text-xs" title="Akkauntni xodimdan ajratish">
                  <UserMinus size={14} aria-hidden /> Akkauntni ajratish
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
              <button type="button" onClick={() => setCreating(true)} className="btn-primary text-sm inline-flex items-center gap-1.5">
                <UserPlus size={14} aria-hidden /> Akkaunt ochish
              </button>
              {freeUsers.length > 0 && (
                <button type="button" onClick={() => setLinking(true)} className="btn-soft text-sm inline-flex items-center gap-1.5">
                  <Link2 size={14} aria-hidden /> Mavjudini bog&apos;lash
                </button>
              )}
            </div>
          )}
          {creating && (
            <form
              className="space-y-2 rounded-xl border border-border p-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (username.trim().length >= 3) void create();
              }}
            >
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Login (masalan: sanjar)" className={inputClass} autoFocus autoComplete="off" spellCheck={false} aria-label="Login" />
              <NativeSelect value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass} aria-label="Rol">
                {ASSIGNABLE.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel[r]}
                  </option>
                ))}
              </NativeSelect>
              <p className="text-[11px] text-ink-soft">Parolni tizim yaratadi va bir marta ko&apos;rsatadi.</p>
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              )}
              <div className="flex gap-2">
                <button type="button" onClick={() => setCreating(false)} className="btn-soft text-sm flex-1">
                  Bekor
                </button>
                <button type="submit" disabled={busy || username.trim().length < 3} aria-busy={busy} className="btn-primary text-sm flex-1">
                  Ochish
                </button>
              </div>
            </form>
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
                <button type="button" onClick={() => setLinking(false)} className="btn-soft text-sm flex-1">
                  Bekor
                </button>
                <button type="button" onClick={() => link(linkId)} disabled={!linkId} className="btn-primary text-sm flex-1">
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
