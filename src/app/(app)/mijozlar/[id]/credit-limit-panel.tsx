"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/utils";
import { ShieldAlert, Save } from "lucide-react";
import type { Currency } from "@prisma/client";
import Select from "@/components/select";
import MoneyInput from "@/components/money-input";
import { callApi } from "@/components/staff/api-call";
import { toast } from "@/components/toast";
import { debtInUzs, formatDebt, type DebtByCurrency } from "@/lib/debts";

interface Props {
  clientId: string;
  initial: {
    creditLimit: number;
    creditLimitCurrency: Currency;
    creditLimitEnabled: boolean;
  };
  /** Hozirgi qarz, valyuta bo'yicha (yagona hisob: lib/debts) */
  debt: DebtByCurrency;
  /** 1 USD necha so'm (dollar qarzni so'mli limitga keltirish uchun) */
  usdRate: number | null;
  canWrite: boolean;
}

export default function CreditLimitPanel({ clientId, initial, debt, usdRate, canWrite }: Props) {
  const router = useRouter();
  const [limit, setLimit] = useState(initial.creditLimit);
  const [enabled, setEnabled] = useState(initial.creditLimitEnabled);
  const [currency, setCurrency] = useState<Currency>(initial.creditLimitCurrency);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const savingRef = useRef(false);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);

  // Limit valyutasidagi qarz: so'mli limitda dollar qarz kurs bilan o'giriladi,
  // boshqa valyutali limitda faqat shu valyutadagi qarz hisoblanadi.
  let currentDebt: number;
  let note: string | null = null;
  if (currency === "UZS") {
    const r = debtInUzs(debt, usdRate);
    currentDebt = r.uzs;
    if (Object.keys(r.unconverted).length) note = `O'girib bo'lmagan qarz hisobga kirmadi: ${formatDebt(r.unconverted)}`;
  } else {
    currentDebt = debt[currency] ?? 0;
    const others = { ...debt };
    delete others[currency];
    if (Object.values(others).some((v) => (v ?? 0) > 0.009)) note = `Boshqa valyutadagi qarz hisobga kirmadi: ${formatDebt(others)}`;
  }

  const remaining = enabled ? limit - currentDebt : null;
  const overLimit = enabled && currentDebt > limit;
  // O'zgarish bo'lmasa saqlash tugmasi o'chiq turadi (limitni o'chirib
  // qo'yish ham o'zgarish - shuni saqlash mumkin bo'lishi kerak)
  const [saved, setSaved] = useState(initial);
  const dirty =
    enabled !== saved.creditLimitEnabled ||
    (enabled && (limit !== saved.creditLimit || currency !== saved.creditLimitCurrency));

  async function save() {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setMsg(null);
    const r = await callApi(`/api/clients/${encodeURIComponent(clientId)}/credit-limit`, "PUT", {
      creditLimit: limit,
      creditLimitCurrency: currency,
      creditLimitEnabled: enabled,
    });
    savingRef.current = false;
    setSaving(false);
    if (!r.ok) return setMsg(r.message);
    toast.success("Kredit limit saqlandi");
    setSaved({ creditLimit: limit, creditLimitCurrency: currency, creditLimitEnabled: enabled });
    router.refresh();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) void save();
      }}
      className={`panel p-5 ${overLimit ? "border-rose-200" : ""}`}
    >
      <h2 className="font-bold text-[15px] mb-3 flex items-center gap-2">
        <ShieldAlert size={16} className="text-primary" aria-hidden />
        Kredit limit
      </h2>

      <label className="inline-flex items-center gap-2 mb-3">
        <input type="checkbox" checked={enabled} disabled={!canWrite} onChange={(e) => setEnabled(e.target.checked)} />
        <span className="text-[13px]">Kredit limit yoqilgan</span>
      </label>

      <div className="space-y-2 text-sm">
        <div className="grid grid-cols-2 gap-2">
          <MoneyInput
            value={limit ? String(limit) : ""}
            onChange={(v) => setLimit(Number(v) || 0)}
            decimals
            ariaLabel="Kredit limit summasi"
            disabled={!enabled || !canWrite}
            className="w-full px-3 py-2 rounded-xl border border-border bg-panel disabled:opacity-50"
            placeholder="100 000 000"
          />
          <Select
            value={currency}
            onChange={(v) => setCurrency(v as Currency)}
            disabled={!enabled || !canWrite}
            options={[
              { value: "UZS", label: "so'm" },
              { value: "USD", label: "$" },
              { value: "EUR", label: "EUR" },
              { value: "RUB", label: "RUB" },
            ]}
          />
        </div>

        {enabled && (
          <div className="mt-3 p-3 rounded-xl bg-panel-2 border border-border space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-ink-soft">Joriy qarz:</span>
              <span className="font-semibold tabular-nums">{formatMoney(currentDebt, currency)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-ink-soft">Ruxsat limit:</span>
              <span className="font-semibold tabular-nums">{formatMoney(limit, currency)}</span>
            </div>
            <div className="flex justify-between pt-1 border-t border-border">
              <span className="text-ink-soft text-xs">Qoldiq:</span>
              <span className={`font-bold tabular-nums ${overLimit ? "text-danger" : "text-success"}`}>
                {formatMoney(remaining ?? 0, currency)}
              </span>
            </div>
            {note && <p className="text-[11px] text-ink-soft pt-1">{note}</p>}
            {overLimit && <div className="mt-2 alert-strip is-danger text-xs py-2">Kredit limit oshib ketgan!</div>}
          </div>
        )}

        {canWrite ? (
          <div className="flex items-center justify-end gap-3 pt-1">
            {msg && <p role="alert" className="text-xs text-danger">{msg}</p>}
            <button type="submit" aria-busy={saving} disabled={saving || !dirty} className="btn-soft h-9 px-3 text-xs disabled:opacity-50 disabled:cursor-not-allowed">
              <Save size={13} aria-hidden /> Saqlash
            </button>
          </div>
        ) : (
          <p className="text-[11px] text-ink-soft pt-1">Limitni o&apos;zgartirish uchun &quot;Mijozlar - yozish&quot; huquqi kerak</p>
        )}
      </div>
    </form>
  );
}
