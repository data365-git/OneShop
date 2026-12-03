"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, Printer, Trash2, X, Lock } from "lucide-react";
import { cn, formatMoney } from "@/lib/utils";
import MoneyInput from "@/components/money-input";
import Select from "@/components/select";
import SearchSelect from "@/components/search-select";
import { paymentMethodLabel, paymentStatusLabel, paymentSourceLabel } from "@/lib/labels";
import { recurrenceLabel, round2, type RecurrenceInterval } from "@/lib/finance-core";
import type { FinanceOptions } from "@/lib/finance-options";
import type { PaymentRow } from "@/lib/finance";
import { Field, inputClass, categoryOptions, splitCategoryValue, postJson, DirBadge, StatusBadge } from "./ui";

/** Oyna qobig'i: qoraygan fon, Esc va fon bosilganda yopiladi */
export function Overlay({
  title,
  onClose,
  children,
  footer,
  size = "max-w-xl",
  className,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: string;
  className?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/40 p-3 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0" onClick={onClose}>
      <div
        role="dialog"
        className={cn("bg-panel rounded-2xl shadow-2xl w-full my-4 animate-fadeIn print:shadow-none print:my-0", size, className)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border print:hidden">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} aria-label="Yopish" className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft">
            <X size={18} />
          </button>
        </div>
        <div className="px-5 py-4 max-h-[75vh] overflow-y-auto print:max-h-none print:overflow-visible">{children}</div>
        {footer && <div className="px-5 py-4 border-t border-border print:hidden">{footer}</div>}
      </div>
    </div>
  );
}

// ── Tahrirlash ──────────────────────────────────────────────────

export function EditPaymentModal({
  payment,
  options,
  canWrite,
  onClose,
  onReceipt,
}: {
  payment: PaymentRow;
  options: FinanceOptions;
  canWrite: boolean;
  onClose: () => void;
  onReceipt: (p: PaymentRow) => void;
}) {
  const router = useRouter();
  const p = payment;
  const locked = !!p.lockReason;
  const [kind, setKind] = useState<"IN" | "OUT">(p.dir === "OUT" ? "OUT" : "IN");
  const [amount, setAmount] = useState(String(p.amount));
  const [accountId, setAccountId] = useState(p.accountId ?? "");
  const [targetAccountId, setTargetAccountId] = useState(p.targetAccountId ?? "");
  const [targetAmount, setTargetAmount] = useState(p.targetAmount ? String(p.targetAmount) : "");
  const [category, setCategory] = useState(p.subcategoryId ? `sub:${p.subcategoryId}` : (p.categoryId ?? ""));
  const [counterpartyId, setCounterpartyId] = useState(p.counterpartyId ?? "");
  const [counterpartyName, setCounterpartyName] = useState(p.counterpartyId ? "" : (p.counterpartyName ?? ""));
  const [status, setStatus] = useState<string>(p.status);
  const [method, setMethod] = useState<string>(p.paymentMethod);
  const [date, setDate] = useState(p.dateOnly);
  const [time, setTime] = useState(p.time);
  const [department, setDepartment] = useState(p.department ?? "");
  const [project, setProject] = useState(p.project ?? "");
  const [responsibleId, setResponsibleId] = useState(p.responsibleId ?? "");
  const [description, setDescription] = useState(p.description ?? "");
  const [rate, setRate] = useState(p.exchangeRate ? String(p.exchangeRate) : "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [trashReason, setTrashReason] = useState<string | null>(null);

  const account = options.accounts.find((a) => a.id === accountId);
  const target = options.accounts.find((a) => a.id === targetAccountId);
  const currency = account?.currency ?? p.currency;
  const cross = p.dir === "TRANSFER" && !!target && target.currency !== currency;
  const catOpts = useMemo(
    () =>
      categoryOptions(options.categories, kind === "IN" ? "income" : "expense", {
        withSubs: true,
        keepId: p.categoryId,
        keepSubId: p.subcategoryId,
      }),
    [options.categories, kind, p.categoryId, p.subcategoryId]
  );
  const accountOpts = options.accounts
    .filter((a) => a.isActive || a.id === p.accountId || a.id === p.targetAccountId)
    .filter((a) => p.dir !== "TRANSFER" || a.currency === p.currency || a.id === p.targetAccountId)
    .map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }));
  const depOpts = [
    { value: "", label: "- tanlanmagan -" },
    ...options.departments.filter((d) => d.isActive || d.name === p.department).map((d) => ({ value: d.name, label: d.name })),
    ...(p.department && !options.departments.some((d) => d.name === p.department) ? [{ value: p.department, label: p.department }] : []),
  ];

  async function save() {
    setError("");
    const amt = Number(amount);
    if (!(amt > 0)) return setError("Summani kiriting");
    const body: Record<string, unknown> = {
      date,
      time,
      paymentMethod: method,
      department: department || null,
      project: project.trim() || null,
      responsibleId: responsibleId || null,
      description: description.trim(),
    };
    if (!locked) {
      body.amount = amt;
      body.accountId = accountId;
      body.status = status;
    }
    if (p.dir === "TRANSFER") {
      if (!locked) {
        body.targetAccountId = targetAccountId;
        body.targetAmount = cross ? Number(targetAmount) || null : null;
      }
    } else {
      if (!locked && kind !== p.dir) body.kind = kind;
      const c = splitCategoryValue(options.categories, category);
      body.categoryId = c.categoryId;
      body.subcategoryId = c.subcategoryId;
      if (counterpartyId) body.counterpartyId = counterpartyId;
      else if (counterpartyName.trim() !== (p.counterpartyId ? "" : (p.counterpartyName ?? ""))) {
        body.counterpartyId = null;
        body.counterpartyName = counterpartyName.trim() || null;
      } else if (p.counterpartyId && !counterpartyId) {
        body.counterpartyId = null;
        body.counterpartyName = null;
      }
      if (currency !== "USD") body.exchangeRate = Number(rate) > 0 ? Number(rate) : null;
    }
    setSaving(true);
    try {
      await postJson(`/api/moliya/tranzaksiya/${p.id}`, body, "PATCH");
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setSaving(false);
    }
  }

  async function trash() {
    setSaving(true);
    setError("");
    try {
      await postJson(`/api/moliya/tranzaksiya/${p.id}/trash`, { reason: trashReason || undefined });
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setSaving(false);
    }
  }

  const readOnly = !canWrite;

  return (
    <Overlay
      title={
        <span className="flex items-center gap-2">
          {readOnly ? "Operatsiya" : "Tahrirlash"} <span className="text-ink-soft font-mono text-base">{p.number}</span>
          <DirBadge dir={p.dir} />
        </span>
      }
      onClose={onClose}
      footer={
        trashReason !== null ? (
          <div className="space-y-2">
            <input
              autoFocus
              value={trashReason}
              onChange={(e) => setTrashReason(e.target.value)}
              placeholder="Sababi (ixtiyoriy)"
              className={inputClass}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setTrashReason(null)} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
                Bekor qilish
              </button>
              <button onClick={trash} disabled={saving} className="px-4 py-2 rounded-xl bg-danger text-white text-sm font-semibold disabled:opacity-50">
                Korzinaga yuborish
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <button
                onClick={() => onReceipt(p)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border text-sm font-semibold hover:bg-gray-50"
              >
                <Printer size={14} /> Chek
              </button>
              {canWrite && !locked && (
                <button
                  onClick={() => setTrashReason("")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-danger/30 text-danger text-sm font-semibold hover:bg-danger/5"
                >
                  <Trash2 size={14} /> Korzinaga
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button onClick={onClose} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold hover:bg-gray-50">
                Yopish
              </button>
              {canWrite && (
                <button onClick={save} disabled={saving} className="px-5 py-2 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50">
                  {saving ? "Saqlanmoqda..." : "Saqlash"}
                </button>
              )}
            </div>
          </div>
        )
      }
    >
      <fieldset disabled={readOnly || saving} className="space-y-3">
        {locked && (
          <p className="flex items-start gap-2 text-xs rounded-xl bg-amber-50 text-amber-800 border border-amber-200 p-2.5">
            <Lock size={14} className="shrink-0 mt-0.5" /> {p.lockReason}
          </p>
        )}
        {p.dir !== "TRANSFER" && (
          <div className="grid grid-cols-2 gap-2">
            {(["IN", "OUT"] as const).map((k) => (
              <button
                key={k}
                type="button"
                disabled={locked}
                onClick={() => {
                  setKind(k);
                  if (k !== kind) setCategory("");
                }}
                className={cn(
                  "py-2 rounded-xl text-sm font-semibold border transition disabled:opacity-60",
                  kind === k
                    ? k === "IN"
                      ? "bg-success/10 border-success text-success"
                      : "bg-danger/10 border-danger text-danger"
                    : "border-border text-ink-soft hover:bg-gray-50"
                )}
              >
                {k === "IN" ? "Kirim" : "Chiqim"}
              </button>
            ))}
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label={`Summa (${currency})`}>
            <MoneyInput value={amount} onChange={setAmount} decimals={currency !== "UZS"} className={inputClass} disabled={locked || readOnly} ariaLabel="Summa" />
          </Field>
          <Field label="Holat" hint="Faqat tasdiqlangani balansga kiradi">
            <Select
              value={status}
              onChange={setStatus}
              disabled={locked || readOnly}
              options={Object.entries(paymentStatusLabel).map(([value, label]) => ({ value, label }))}
            />
          </Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label={p.dir === "TRANSFER" ? "Qaysi hisobdan" : "Hisob"}>
            <Select value={accountId} onChange={setAccountId} disabled={locked || readOnly} options={accountOpts} />
          </Field>
          {p.dir === "TRANSFER" ? (
            <Field label="Qaysi hisobga">
              <Select
                value={targetAccountId}
                onChange={setTargetAccountId}
                disabled={locked || readOnly}
                options={options.accounts
                  .filter((a) => (a.isActive || a.id === p.targetAccountId) && a.id !== accountId)
                  .map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
              />
            </Field>
          ) : (
            <Field label="To'lov usuli">
              <Select value={method} onChange={setMethod} options={Object.entries(paymentMethodLabel).map(([value, label]) => ({ value, label }))} />
            </Field>
          )}
        </div>
        {cross && (
          <Field label={`Tushgan summa (${target!.currency})`}>
            <MoneyInput value={targetAmount} onChange={setTargetAmount} decimals={target!.currency !== "UZS"} className={inputClass} disabled={locked || readOnly} />
          </Field>
        )}
        {p.dir !== "TRANSFER" && (
          <>
            <Field label="Kategoriya">
              <SearchSelect value={category} onChange={setCategory} options={catOpts} placeholder="- kategoriyasiz -" clearable ariaLabel="Kategoriya" />
            </Field>
            <Field label="Kontragent">
              <SearchSelect
                value={counterpartyId}
                onChange={(v) => {
                  setCounterpartyId(v);
                  if (v) setCounterpartyName("");
                }}
                options={options.counterparties.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="- tanlanmagan -"
                allowFreeText
                onFreeText={setCounterpartyName}
                freeTextValue={counterpartyName}
                clearable
                ariaLabel="Kontragent"
              />
            </Field>
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sana">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Vaqt">
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} />
          </Field>
        </div>
        {p.dir !== "TRANSFER" && currency !== "USD" && (
          <Field
            label={`Kurs: 1 USD = ? ${currency}`}
            hint={Number(rate) > 0 && Number(amount) > 0 ? `≈ ${formatMoney(round2(Number(amount) / Number(rate)), "USD")}` : "Kurs bo'lmasa dollar hisobiga kirmaydi"}
          >
            <MoneyInput value={rate} onChange={setRate} decimals className={inputClass} ariaLabel="Kurs" />
          </Field>
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Bo'lim">
            <Select value={department} onChange={setDepartment} options={depOpts} placeholder="- tanlanmagan -" disabled={readOnly} />
          </Field>
          <Field label="Mas'ul (kim)">
            <SearchSelect
              value={responsibleId}
              onChange={setResponsibleId}
              options={options.users.map((u) => ({ value: u.id, label: u.name }))}
              placeholder="- tanlanmagan -"
              clearable
              ariaLabel="Mas'ul"
            />
          </Field>
        </div>
        <Field label="Loyiha">
          <input value={project} onChange={(e) => setProject(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Izoh">
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={inputClass} />
        </Field>
        <div className="text-xs text-ink-soft space-y-0.5">
          <p>
            Manba: {paymentSourceLabel[p.sourceType as keyof typeof paymentSourceLabel] ?? p.sourceType}
            {p.orderNumber && ` - ${p.orderNumber}`} · Kiritgan: {p.createdByName ?? "-"}
          </p>
          {p.recurrence && (
            <p>
              Takroriy: {recurrenceLabel[p.recurrence as RecurrenceInterval] ?? p.recurrence}
              {p.recurrenceNextOn && `, keyingisi ${p.recurrenceNextOn}`}
            </p>
          )}
          {p.attachment && (
            <a href={`/api/moliya/attachments/${p.attachment.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary font-semibold">
              <Paperclip size={12} /> {p.attachment.name}
            </a>
          )}
        </div>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </fieldset>
    </Overlay>
  );
}

// ── Ommaviy tahrirlash ─────────────────────────────────────────

export function BatchEditModal({
  ids,
  options,
  onClose,
  onDone,
}: {
  ids: string[];
  options: FinanceOptions;
  onClose: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [department, setDepartment] = useState("");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [method, setMethod] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const keep = { value: "", label: "- o'zgartirmaslik -" };

  async function apply() {
    const updates: Record<string, string> = {};
    if (status) updates.status = status;
    if (department) updates.department = department;
    if (accountId) updates.accountId = accountId;
    if (categoryId) updates.categoryId = categoryId;
    if (method) updates.paymentMethod = method;
    if (Object.keys(updates).length === 0) return setError("Kamida bitta maydonni tanlang");
    setSaving(true);
    setError("");
    try {
      await postJson("/api/moliya/tranzaksiya/batch", { ids, updates });
      onDone();
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Overlay
      title={`Ommaviy tahrirlash: ${ids.length} ta`}
      onClose={onClose}
      size="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
            Bekor qilish
          </button>
          <button onClick={apply} disabled={saving} className="px-5 py-2 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50">
            {saving ? "Saqlanmoqda..." : "Qo'llash"}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-ink-soft">Faqat tanlangan maydonlar o&apos;zgaradi, qolganlari o&apos;z holicha qoladi.</p>
        <Field label="Holat">
          <Select value={status} onChange={setStatus} options={[keep, ...Object.entries(paymentStatusLabel).map(([value, label]) => ({ value, label }))]} />
        </Field>
        <Field label="Bo'lim">
          <Select value={department} onChange={setDepartment} options={[keep, ...options.departments.filter((d) => d.isActive).map((d) => ({ value: d.name, label: d.name }))]} />
        </Field>
        <Field label="Hisob" hint="Faqat shu valyutadagi operatsiyalar uchun">
          <Select value={accountId} onChange={setAccountId} options={[keep, ...options.accounts.filter((a) => a.isActive).map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))]} />
        </Field>
        <Field label="Kategoriya" hint="Kirim kategoriyasi faqat kirimlarga, chiqimniki chiqimlarga">
          <SearchSelect
            value={categoryId}
            onChange={setCategoryId}
            options={[
              ...categoryOptions(options.categories, "income").map((o) => ({ ...o, group: "Kirim" })),
              ...categoryOptions(options.categories, "expense").map((o) => ({ ...o, group: "Chiqim" })),
            ]}
            placeholder="- o'zgartirmaslik -"
            clearable
          />
        </Field>
        <Field label="To'lov usuli">
          <Select value={method} onChange={setMethod} options={[keep, ...Object.entries(paymentMethodLabel).map(([value, label]) => ({ value, label }))]} />
        </Field>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </div>
    </Overlay>
  );
}

// ── Chek ────────────────────────────────────────────────────────

function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-ink-soft">{label}</span>
      <span className={cn("text-right", strong ? "font-bold text-ink" : "font-semibold text-ink")}>{value}</span>
    </div>
  );
}

export function ReceiptModal({ payment: p, onClose }: { payment: PaymentRow; onClose: () => void }) {
  return (
    <Overlay
      title="Chek"
      onClose={onClose}
      size="max-w-sm"
      className="receipt-print"
      footer={
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
            Yopish
          </button>
          <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold">
            <Printer size={14} /> Chop etish
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="text-center pb-3 border-b border-dashed border-border">
          <p className="text-xs uppercase tracking-widest text-ink-soft">OneShop</p>
          <p className="text-lg font-bold">{p.receipt}</p>
          <p className="text-xs text-ink-soft">
            {p.number} · {p.dateOnly} {p.time}
          </p>
        </div>
        <div className="flex justify-center gap-2">
          <DirBadge dir={p.dir} />
          <StatusBadge status={p.status} />
        </div>
        <p className={cn("text-center text-2xl font-bold tabular-nums", p.dir === "IN" ? "text-success" : p.dir === "OUT" ? "text-danger" : "text-blue-600")}>
          {p.dir === "IN" ? "+" : p.dir === "OUT" ? "-" : ""}
          {formatMoney(p.amount, p.currency)}
        </p>
        <div className="space-y-1.5 pt-2 border-t border-dashed border-border">
          <Row label="Hisob" value={p.accountName ?? "-"} />
          {p.dir === "TRANSFER" && <Row label="Qabul qiluvchi" value={p.targetAccountName ?? "-"} />}
          {p.targetAmount !== null && p.targetCurrency && <Row label="Tushgan summa" value={formatMoney(p.targetAmount, p.targetCurrency)} />}
          {p.categoryName && <Row label="Kategoriya" value={p.subcategoryName ? `${p.categoryName} / ${p.subcategoryName}` : p.categoryName} />}
          {p.counterpartyName && <Row label="Kontragent" value={p.counterpartyName} />}
          <Row label="To'lov usuli" value={paymentMethodLabel[p.paymentMethod]} />
          {p.department && <Row label="Bo'lim" value={p.department} />}
          {p.project && <Row label="Loyiha" value={p.project} />}
          {p.usdAmount !== null && p.currency !== "USD" && (
            <Row label="Dollar ekvivalenti" value={`${formatMoney(p.usdAmount, "USD")}${p.exchangeRate ? ` (1$ = ${p.exchangeRate})` : ""}`} />
          )}
          {p.responsibleName && <Row label="Mas'ul" value={p.responsibleName} />}
          <Row label="Kiritgan" value={p.createdByName ?? "-"} />
          {p.description && <Row label="Izoh" value={p.description} />}
        </div>
        {p.attachment && (
          <a
            href={`/api/moliya/attachments/${p.attachment.id}`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-1 text-sm text-primary font-semibold print:hidden"
          >
            <Paperclip size={13} /> {p.attachment.name}
          </a>
        )}
        <div className="pt-6 grid grid-cols-2 gap-6 text-xs text-ink-soft">
          <div className="border-t border-border pt-1 text-center">Topshirdi</div>
          <div className="border-t border-border pt-1 text-center">Qabul qildi</div>
        </div>
      </div>
    </Overlay>
  );
}

