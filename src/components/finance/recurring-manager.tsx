"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2, CheckCircle2, Pause, Play } from "lucide-react";
import { cn, formatMoney } from "@/lib/utils";
import { useDialog } from "@/components/use-dialog";
import MoneyInput from "@/components/money-input";
import { RECURRENCE_INTERVALS, recurrenceLabel, daysUntil, type RecurrenceInterval } from "@/lib/finance-core";
import type { FinanceOptions } from "@/lib/finance-options";
import { Overlay } from "./modals";
import PaymentModal, { type PaymentPreset } from "./payment-modal";
import { Field, inputClass, postJson, categoryOptions } from "./ui";
import { NativeSelect } from "@/components/select";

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
  const { confirm, alert, Dialog } = useDialog();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [preset, setPreset] = useState<PaymentPreset | null>(null);

  const monthKey = today.slice(0, 7);
  const active = items.filter((i) => i.isActive);
  const thisMonth = active.filter((i) => i.nextDueOn.slice(0, 7) <= monthKey);
  const expected = new Map<string, number>();
  for (const i of thisMonth) expected.set(i.currency, (expected.get(i.currency) ?? 0) + i.amount);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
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
    if (!draft) return;
    const amount = Number(draft.amount);
    if (!draft.name.trim()) return setErr("Nomini kiriting");
    if (!(amount > 0)) return setErr("Summa musbat bo'lishi kerak");
    if (!draft.nextDueOn) return setErr("Keyingi to'lov sanasini kiriting");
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
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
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
      <div className="grid sm:grid-cols-3 gap-3 mb-4">
        <div className="panel p-4">
          <p className="text-xs text-ink-soft font-medium">Faol to&apos;lovlar</p>
          <p className="text-2xl font-bold">{active.length}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-ink-soft font-medium">Shu oy kutilayotgan</p>
          <p className="text-2xl font-bold">{thisMonth.length}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-ink-soft font-medium">Shu oy summasi</p>
          {expected.size === 0 ? (
            <p className="text-2xl font-bold">0</p>
          ) : (
            [...expected].map(([c, v]) => (
              <p key={c} className="text-lg font-bold tabular-nums">
                {formatMoney(v, c)}
              </p>
            ))
          )}
        </div>
      </div>

      <section className="panel p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold">Ro&apos;yxat</h3>
          {canWrite && (
            <button
              onClick={() => openDraft()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-primary-dark"
            >
              <Plus size={15} /> Takroriy to&apos;lov
            </button>
          )}
        </div>
        {items.length === 0 && (
          <p className="text-sm text-ink-soft py-4">Hali takroriy to&apos;lov yo&apos;q. Masalan: ijara, internet, kommunal, dasturiy obuna.</p>
        )}
        <div className="space-y-1.5">
          {items.map((i) => {
            const days = daysUntil(i.nextDueOn, today);
            const badge = !i.isActive
              ? { text: "To'xtatilgan", cls: "bg-gray-100 text-ink-soft" }
              : days < 0
                ? { text: `${-days} kun kechikdi`, cls: "bg-danger/10 text-danger" }
                : days === 0
                  ? { text: "Bugun", cls: "bg-amber-100 text-amber-700" }
                  : days <= 3
                    ? { text: `${days} kundan keyin`, cls: "bg-amber-100 text-amber-700" }
                    : { text: `${days} kundan keyin`, cls: "bg-gray-100 text-ink-soft" };
            return (
              <div key={i.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border px-3 py-2.5", !i.isActive && "opacity-60")}>
                <div className="flex-1 min-w-[180px]">
                  <p className="font-semibold">{i.name}</p>
                  <p className="text-xs text-ink-soft">
                    {recurrenceLabel[i.interval]}
                    {i.categoryName ? ` · ${i.categoryName}` : ""}
                    {i.accountName ? ` · ${i.accountName}` : ""}
                    {i.department ? ` · ${i.department}` : ""}
                    {i.counterpartyName ? ` · ${i.counterpartyName}` : ""}
                    {i.paymentsCount > 0 ? ` · ${i.paymentsCount} marta to'langan` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold tabular-nums">{formatMoney(i.amount, i.currency)}</p>
                  <p className="text-xs text-ink-soft">{i.nextDueOn.split("-").reverse().join(".")}</p>
                </div>
                <span className={cn("chip text-xs font-semibold", badge.cls)}>{badge.text}</span>
                {canWrite && (
                  <div className="flex items-center gap-1">
                    {i.isActive && (
                      <button
                        onClick={() => pay(i)}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-success/10 text-success text-xs font-semibold hover:bg-success/20"
                      >
                        <CheckCircle2 size={14} /> To&apos;landi
                      </button>
                    )}
                    <button
                      onClick={() => act(() => postJson(`/api/moliya/takroriy/${i.id}`, { isActive: !i.isActive }, "PATCH"))}
                      aria-label={i.isActive ? `To'xtatish: ${i.name}` : `Qayta yoqish: ${i.name}`}
                      className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft"
                    >
                      {i.isActive ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                    <button onClick={() => openDraft(i)} aria-label={`Tahrirlash: ${i.name}`} className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft">
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={async () => {
                        if (!(await confirm(`"${i.name}" o'chirilsinmi? Avval yozilgan to'lovlar saqlanib qoladi.`))) return;
                        await act(() => postJson(`/api/moliya/takroriy/${i.id}`, undefined, "DELETE"));
                      }}
                      aria-label={`O'chirish: ${i.name}`}
                      className="p-1.5 rounded-lg hover:bg-danger/5 text-danger"
                    >
                      <Trash2 size={14} />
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
          footer={
            <div className="flex justify-end gap-2">
              <button onClick={() => setDraft(null)} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
                Bekor qilish
              </button>
              <button onClick={save} disabled={saving} className="px-5 py-2 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50">
                {saving ? "Saqlanmoqda..." : "Saqlash"}
              </button>
            </div>
          }
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <Field label="Nomi">
                <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} placeholder="Masalan: Sex ijarasi" />
              </Field>
            </div>
            <Field label="Summa">
              <MoneyInput value={draft.amount} onChange={(v) => setDraft({ ...draft, amount: v })} className={inputClass} ariaLabel="Summa" />
            </Field>
            <Field label="Valyuta">
              <NativeSelect
                value={draft.currency}
                onChange={(e) => setDraft({ ...draft, currency: e.target.value, accountId: "" })}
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
              <input type="date" value={draft.nextDueOn} onChange={(e) => setDraft({ ...draft, nextDueOn: e.target.value })} className={inputClass} />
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
            {err && <p className="sm:col-span-2 text-sm text-danger">{err}</p>}
          </div>
        </Overlay>
      )}

      <PaymentModal open={!!preset} onClose={() => setPreset(null)} options={options} preset={preset} />
    </div>
  );
}
