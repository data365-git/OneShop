"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2, CheckCircle2, Pause, Play, Search } from "lucide-react";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import MoneyInput from "@/components/money-input";
import DatePicker from "@/components/date-picker";
import { RECURRENCE_INTERVALS, recurrenceLabel, daysUntil, type RecurrenceInterval } from "@/lib/finance-core";
import type { FinanceOptions } from "@/lib/finance-options";
import { Overlay } from "./modals";
import PaymentModal, { type PaymentPreset } from "./payment-modal";
import { Field, inputClass, postJson, categoryOptions } from "./ui";
import Select, { NativeSelect } from "@/components/select";

export interface ManagedRecurring {
  id: string;
  name: string;
  amount: number;
  currency: string;
  accountId: string | null;
  accountName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  department: string | null;
  counterpartyName: string | null;
  interval: RecurrenceInterval;
  nextDueOn: string;
  isActive: boolean;
  notes: string | null;
  lastPaidAt: string | null;
  paymentsCount: number;
}

type Draft = {
  id?: string;
  name: string;
  amount: string;
  currency: string;
  accountId: string;
  categoryId: string;
  department: string;
  counterpartyName: string;
  interval: RecurrenceInterval;
  nextDueOn: string;
  notes: string;
};

const CURRENCIES = ["UZS", "USD", "EUR", "RUB"];

// Takroriy to'lovlar: ijara, internet, obunalar. "To'landi" - oldindan
// to'ldirilgan chiqim oynasini ochadi, saqlangach keyingi sana suriladi.
export default function RecurringManager({
  items,
  options,
  today,
  canWrite,
}: {
  items: ManagedRecurring[];
  options: FinanceOptions;
  today: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const saveRef = useRef(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [preset, setPreset] = useState<PaymentPreset | null>(null);
  const [q, setQ] = useState("");
  const [statusF, setStatusF] = useState("");
  const [sort, setSort] = useState("due");

  const ql = q.trim().toLowerCase();
  const shown = items
    .filter((i) => (statusF === "active" ? i.isActive : statusF === "paused" ? !i.isActive : true))
    .filter((i) => !ql || `${i.name} ${i.categoryName ?? ""} ${i.counterpartyName ?? ""} ${i.accountName ?? ""} ${i.department ?? ""}`.toLowerCase().includes(ql))
    .sort((a, b) =>
      sort === "name_asc"
        ? a.name.localeCompare(b.name)
        : sort === "name_desc"
          ? b.name.localeCompare(a.name)
          : sort === "amount_desc"
            ? b.amount - a.amount
            : sort === "due_desc"
              ? b.nextDueOn.localeCompare(a.nextDueOn)
              : Number(b.isActive) - Number(a.isActive) || a.nextDueOn.localeCompare(b.nextDueOn)
    );
  const filtersOn = !!(ql || statusF);

  const monthKey = today.slice(0, 7);
  const active = items.filter((i) => i.isActive);
  const thisMonth = active.filter((i) => i.nextDueOn.slice(0, 7) <= monthKey);
  const expected = new Map<string, number>();
  for (const i of thisMonth) expected.set(i.currency, (expected.get(i.currency) ?? 0) + i.amount);

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      if (done) toast.success(done);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    }
  }

  function openDraft(i?: ManagedRecurring) {
    setErr("");
    setDraft(
      i
        ? {
            id: i.id,
            name: i.name,
            amount: String(i.amount),
            currency: i.currency,
            accountId: i.accountId ?? "",
            categoryId: i.categoryId ?? "",
            department: i.department ?? "",
            counterpartyName: i.counterpartyName ?? "",
            interval: i.interval,
            nextDueOn: i.nextDueOn,
            notes: i.notes ?? "",
          }
        : {
            name: "",
            amount: "",
            currency: "UZS",
            accountId: "",
            categoryId: "",
            department: "",
            counterpartyName: "",
            interval: "monthly",
            nextDueOn: today,
            notes: "",
          }
    );
  }

  async function save() {
    if (!draft || saveRef.current) return;
    const amount = Number(draft.amount);
    if (!draft.name.trim()) return setErr("Nomini kiriting");
    if (!(amount > 0)) return setErr("Summa musbat bo'lishi kerak");
    if (!draft.nextDueOn) return setErr("Keyingi to'lov sanasini kiriting");
    saveRef.current = true;
    setSaving(true);
    setErr("");
    try {
      const body = {
        name: draft.name.trim(),
        amount,
        currency: draft.currency,
        accountId: draft.accountId || null,
        categoryId: draft.categoryId || null,
        department: draft.department || null,
        counterpartyName: draft.counterpartyName.trim() || null,
        interval: draft.interval,
        nextDueOn: draft.nextDueOn,
        notes: draft.notes.trim() || null,
      };
      if (draft.id) await postJson(`/api/moliya/takroriy/${draft.id}`, body, "PATCH");
      else await postJson("/api/moliya/takroriy", body);
      toast.success(draft.id ? `"${body.name}" saqlandi` : `"${body.name}" takroriy to'lovi qo'shildi`);
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  }

  function pay(i: ManagedRecurring) {
    const acc = i.accountId ?? options.accounts.find((a) => a.isActive && a.currency === i.currency)?.id ?? null;
    setPreset({
      kind: "OUT",
      accountId: acc,
      amount: i.amount,
      categoryId: i.categoryId,
      department: i.department,
      description: i.name,
      counterpartyName: i.counterpartyName,
      recurringPaymentId: i.id,
      title: `To'lov: ${i.name}`,
    });
  }

  const accountsForDraft = options.accounts.filter((a) => a.isActive && (!draft || a.currency === draft.currency));

  return (
    <div>
      {Dialog}
      <div className="grid sm:grid-cols-3 gap-4 mb-4">
        <Kpi label="Faol to'lovlar">{active.length}</Kpi>
        <Kpi label="Shu oy va muddati o'tgan">{thisMonth.length || <span className="text-ink-soft">-</span>}</Kpi>
        <Kpi label="Kutilayotgan summa">
          {expected.size === 0 ? (
            <span className="text-ink-soft">-</span>
          ) : (
            [...expected].map(([c, v]) => (
              <span key={c} className="block">
                {formatMoney(v, c)}
              </span>
            ))
          )}
        </Kpi>
      </div>

      <section className="panel p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-[15px]">Ro&apos;yxat</h3>
          {canWrite && (
            <button type="button" onClick={() => openDraft()} className="btn-primary h-8 px-3 text-xs">
              <Plus size={14} aria-hidden /> Yangi takroriy to&apos;lov
            </button>
          )}
        </div>
        {items.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <label className="relative flex-1 min-w-[160px]">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-soft" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nomi, kategoriya, hisob..." aria-label="Qidirish" className={cn(inputClass, "pl-8 py-1.5")} />
            </label>
            <div className="w-36">
              <Select
                value={statusF}
                onChange={setStatusF}
                options={[
                  { value: "", label: "Hammasi" },
                  { value: "active", label: "Faol" },
                  { value: "paused", label: "To'xtatilgan" },
                ]}
              />
            </div>
            <div className="w-48">
              <Select
                value={sort}
                onChange={setSort}
                options={[
                  { value: "due", label: "Muddati yaqin avval" },
                  { value: "due_desc", label: "Muddati uzoq avval" },
                  { value: "amount_desc", label: "Summa: kattadan kichikka" },
                  { value: "name_asc", label: "Nom: A-Z" },
                  { value: "name_desc", label: "Nom: Z-A" },
                ]}
              />
            </div>
          </div>
        )}
        {items.length === 0 && (
          <p className="text-[13px] text-ink-soft py-4">
            Hali takroriy to&apos;lov yo&apos;q. Masalan: ijara, internet, kommunal, dasturiy obuna.
            {canWrite && " Yuqoridagi tugma bilan qo'shing."}
          </p>
        )}
        {items.length > 0 && shown.length === 0 && filtersOn && (
          <p className="text-[13px] text-ink-soft py-4">
            Filtr bo&apos;yicha hech narsa topilmadi.{" "}
            <button type="button" className="text-primary font-semibold" onClick={() => { setQ(""); setStatusF(""); }}>
              Filtrni tozalash
            </button>
          </p>
        )}
        <div className="space-y-1.5">
          {shown.map((i) => {
            const days = daysUntil(i.nextDueOn, today);
            const badge = !i.isActive
              ? { text: "To'xtatilgan", cls: "bg-slate-100 text-slate-600" }
              : days < 0
                ? { text: `${-days} kun kechikdi`, cls: "bg-rose-50 text-rose-700" }
                : days === 0
                  ? { text: "Bugun", cls: "bg-amber-50 text-amber-700" }
                  : days <= 3
                    ? { text: `${days} kundan keyin`, cls: "bg-amber-50 text-amber-700" }
                    : { text: `${days} kundan keyin`, cls: "bg-slate-100 text-slate-600" };
            return (
              <div key={i.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border px-3 py-2.5 hover:bg-panel-2", !i.isActive && "opacity-60")}>
                <div className="flex-1 min-w-[180px]">
                  <p className="text-[13px] font-semibold">{i.name}</p>
                  <p className="text-xs text-ink-soft">
                    {recurrenceLabel[i.interval]}
                    {i.categoryName ? ` · ${i.categoryName}` : ""}
                    {i.accountName ? ` · ${i.accountName}` : ""}
                    {i.department ? ` · ${i.department}` : ""}
                    {i.counterpartyName ? ` · ${i.counterpartyName}` : ""}
                    {i.paymentsCount > 0 && (
                      <>
                        {" · "}
                        <Link href={`/moliya/tranzaksiyalar?recurring=${i.id}`} className="hover:text-primary hover:underline" title="Shu takroriy to'lov bo'yicha barcha operatsiyalar">
                          {i.paymentsCount} marta to&apos;langan
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <div className="text-right sm:w-[130px]">
                  <p className="text-[13px] font-bold tabular-nums">{formatMoney(i.amount, i.currency)}</p>
                  <p className="text-xs text-ink-soft">{formatDate(i.nextDueOn)}</p>
                </div>
                <span className="sm:w-[120px] flex sm:justify-center">
                  <span className={cn("chip", badge.cls)}>{badge.text}</span>
                </span>
                {canWrite && (
                  <div className="flex items-center gap-1">
                    {i.isActive && (
                      <button
                        type="button"
                        onClick={() => pay(i)}
                        title="To'lovni yozish - keyingi muddat avtomatik suriladi"
                        className="btn-soft h-8 px-3 text-xs"
                      >
                        <CheckCircle2 size={14} aria-hidden /> To&apos;lash
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          i.isActive &&
                          !(await confirm(`"${i.name}" to'xtatilsinmi? Eslatmalar kelmaydi va prognozga kirmaydi, keyin qayta yoqish mumkin.`, {
                            title: "To'xtatish",
                            confirmLabel: "To'xtatish",
                          }))
                        )
                          return;
                        await act(() => postJson(`/api/moliya/takroriy/${i.id}`, { isActive: !i.isActive }, "PATCH"), i.isActive ? `"${i.name}" to'xtatildi` : `"${i.name}" qayta yoqildi`);
                      }}
                      title={i.isActive ? "To'xtatish" : "Qayta yoqish"}
                      aria-label={i.isActive ? `To'xtatish: ${i.name}` : `Qayta yoqish: ${i.name}`}
                      className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft"
                    >
                      {i.isActive ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
                    </button>
                    <button type="button" onClick={() => openDraft(i)} title="Tahrirlash" aria-label={`Tahrirlash: ${i.name}`} className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft">
                      <Pencil size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!(await confirm(`"${i.name}" o'chirilsinmi? Avval yozilgan to'lovlar saqlanib qoladi.`, { title: "Takroriy to'lovni o'chirish", confirmLabel: "O'chirish" }))) return;
                        await act(() => postJson(`/api/moliya/takroriy/${i.id}`, undefined, "DELETE"), `"${i.name}" o'chirildi`);
                      }}
                      title="O'chirish"
                      aria-label={`O'chirish: ${i.name}`}
                      className="w-8 h-8 grid place-items-center rounded-lg hover:bg-danger/5 text-ink-soft hover:text-danger"
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {draft && (
        <Overlay
          title={draft.id ? "Takroriy to'lovni tahrirlash" : "Yangi takroriy to'lov"}
          onClose={() => setDraft(null)}
          size="max-w-lg"
          busy={saving}
          onSubmit={save}
          error={err}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} disabled={saving} className="btn-soft">
                Bekor qilish
              </button>
              <button type="submit" aria-busy={saving} disabled={saving} className="btn-primary">
                Saqlash
              </button>
            </div>
          }
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <Field label="Nomi" required>
                <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} placeholder="Masalan: Sex ijarasi" />
              </Field>
            </div>
            <Field label="Summa" required>
              <MoneyInput value={draft.amount} onChange={(v) => setDraft({ ...draft, amount: v })} currency={draft.currency} className={inputClass} ariaLabel="Summa" />
            </Field>
            <Field label="Valyuta">
              <NativeSelect
                value={draft.currency}
                onChange={(e) => {
                  // Hisob yangi valyutaga mos kelsa saqlanadi, aks holda tozalanadi
                  const keep = options.accounts.find((a) => a.id === draft.accountId)?.currency === e.target.value;
                  setDraft({ ...draft, currency: e.target.value, accountId: keep ? draft.accountId : "" });
                }}
                className={inputClass}
              >
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Davriylik">
              <NativeSelect value={draft.interval} onChange={(e) => setDraft({ ...draft, interval: e.target.value as RecurrenceInterval })} className={inputClass}>
                {RECURRENCE_INTERVALS.map((r) => (
                  <option key={r} value={r}>
                    {recurrenceLabel[r]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Keyingi to'lov sanasi">
              <DatePicker value={draft.nextDueOn} onChange={(v) => setDraft({ ...draft, nextDueOn: v })} />
            </Field>
            <Field label="Hisob">
              <NativeSelect value={draft.accountId} onChange={(e) => setDraft({ ...draft, accountId: e.target.value })} className={inputClass}>
                <option value="">Tanlanmagan</option>
                {accountsForDraft.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Kategoriya">
              <NativeSelect value={draft.categoryId} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })} className={inputClass}>
                <option value="">Tanlanmagan</option>
                {categoryOptions(options.categories, "expense", { keepId: draft.categoryId }).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Bo'lim">
              <NativeSelect value={draft.department} onChange={(e) => setDraft({ ...draft, department: e.target.value })} className={inputClass}>
                <option value="">Tanlanmagan</option>
                {options.departments
                  .filter((d) => d.isActive || d.name === draft.department)
                  .map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <Field label="Kimga">
              <input value={draft.counterpartyName} onChange={(e) => setDraft({ ...draft, counterpartyName: e.target.value })} className={inputClass} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Izoh">
                <input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} className={inputClass} />
              </Field>
            </div>
          </div>
        </Overlay>
      )}

      <PaymentModal open={!!preset} onClose={() => setPreset(null)} options={options} preset={preset} />
    </div>
  );
}

function Kpi({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="panel p-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{label}</p>
      <p className="mt-1.5 text-xl font-extrabold tabular-nums">{children}</p>
    </div>
  );
}
