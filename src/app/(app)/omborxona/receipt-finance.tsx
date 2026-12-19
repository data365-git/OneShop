"use client";

// Kirim va zakaz bo'yicha kirimda umumiy blok: qo'shimcha xarajatlar
// (logistika, bojxona, yuk tushirish) -> tannarxga taqsimlanadi, va
// yetkazib beruvchiga to'lov (kassadan chiqim, qolgani qarz).

import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import type { Currency } from "@prisma/client";
import Select from "@/components/select";
import MoneyInput from "@/components/money-input";
import { allocateExtras, debtLeft, sumGoods, type RCurrency } from "@/lib/receipt-core";
import { formatMoney } from "@/lib/utils";
import { INPUT, LABEL } from "./fields";

const CURRENCIES = [
  { value: "UZS", label: "so'm" },
  { value: "USD", label: "$" },
  { value: "EUR", label: "€" },
  { value: "RUB", label: "₽" },
];

export interface ExtraRow {
  key: number;
  amount: string;
  currency: Currency;
  note: string;
}
export interface FinanceState {
  extras: ExtraRow[];
  accountId: string;
  paid: string;
  extrasPaid: boolean;
}
export const emptyFinance = (): FinanceState => ({ extras: [], accountId: "", paid: "", extrasPaid: false });

export interface PreviewLine {
  label: string;
  qty: number;
  cost: number | null;
  currency: Currency;
}
interface AccountOpt {
  id: string;
  name: string;
  currency: Currency;
}

const num = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

/** API uchun: {extras, payment} */
export function financePayload(s: FinanceState) {
  const extras = s.extras
    .filter((e) => num(e.amount) > 0)
    .map((e) => ({ amount: num(e.amount), currency: e.currency, note: e.note.trim() || null }));
  const paid = num(s.paid);
  const payment = s.accountId && (paid > 0 || (s.extrasPaid && extras.length > 0)) ? { accountId: s.accountId, amount: paid, extrasPaid: s.extrasPaid && extras.length > 0 } : null;
  return { extras, payment };
}

/** Hisoblar ro'yxati (faqat Moliya ko'rish huquqi bo'lsa keladi) */
function useAccounts() {
  const [accounts, setAccounts] = useState<AccountOpt[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/accounts")
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        setAccounts(d.ok ? (d.data.accounts as (AccountOpt & { isActive: boolean })[]).filter((a) => a.isActive) : []);
      })
      .catch(() => alive && setAccounts([]));
    return () => {
      alive = false;
    };
  }, []);
  return accounts;
}

export default function ReceiptFinance({
  value,
  onChange,
  lines,
  hasSupplier,
  nextKey,
}: {
  value: FinanceState;
  onChange: (v: FinanceState) => void;
  lines: PreviewLine[];
  hasSupplier: boolean;
  nextKey: () => number;
}) {
  const accounts = useAccounts();
  const set = (p: Partial<FinanceState>) => onChange({ ...value, ...p });
  const patchExtra = (key: number, p: Partial<ExtraRow>) => set({ extras: value.extras.map((e) => (e.key === key ? { ...e, ...p } : e)) });

  const valid = lines.filter((l) => l.qty > 0);
  const extras = value.extras.filter((e) => num(e.amount) > 0).map((e) => ({ amount: num(e.amount), currency: e.currency as RCurrency }));
  let perUnit: number[] | null = null;
  let allocErr: string | null = null;
  if (extras.length > 0 && valid.length > 0) {
    try {
      perUnit = allocateExtras(valid.map((l) => ({ qty: l.qty, cost: l.cost, currency: l.currency as RCurrency })), extras).perUnit;
    } catch (e) {
      allocErr = (e as Error).message;
    }
  }
  const goods = sumGoods(valid.map((l) => ({ qty: l.qty, cost: l.cost, currency: l.currency as RCurrency })));
  const goodsCur = Object.keys(goods) as RCurrency[];
  const account = accounts?.find((a) => a.id === value.accountId);
  const paid = num(value.paid);
  const canPay = accounts !== null && accounts.length > 0;

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border p-3 space-y-2">
        <p className="text-xs font-bold">Qo&apos;shimcha xarajatlar</p>
        <p className="text-[11px] text-ink-soft -mt-1">Logistika, bojxona, yuk tushirish. Mahsulot qiymatiga mutanosib tannarxga qo&apos;shiladi.</p>
        {value.extras.map((e, i) => (
          <div key={e.key} className="grid grid-cols-[minmax(0,1.2fr)_5rem_minmax(0,1.4fr)_2rem] gap-2 items-center">
            <MoneyInput
              value={e.amount}
              onChange={(v) => patchExtra(e.key, { amount: v })}
              currency={e.currency}
              ariaLabel={`${i + 1}-xarajat: summa`}
              placeholder="Summa"
              className={INPUT}
            />
            <Select value={e.currency} onChange={(v) => patchExtra(e.key, { currency: v as Currency })} aria-label={`${i + 1}-xarajat: valyuta`} options={CURRENCIES} />
            <input
              value={e.note}
              onChange={(ev) => patchExtra(e.key, { note: ev.target.value })}
              className={INPUT}
              placeholder="Izoh (logistika...)"
              aria-label={`${i + 1}-xarajat: izoh`}
              maxLength={200}
            />
            <button
              type="button"
              onClick={() => set({ extras: value.extras.filter((x) => x.key !== e.key) })}
              className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-danger hover:bg-panel-2"
              aria-label={`${i + 1}-xarajatni olib tashlash`}
            >
              <X size={15} aria-hidden />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => set({ extras: [...value.extras, { key: nextKey(), amount: "", currency: valid[0]?.currency ?? "UZS", note: "" }] })}
          className="btn-soft h-8 px-3 text-xs inline-flex items-center gap-1.5"
        >
          <Plus size={14} aria-hidden /> Xarajat qo&apos;shish
        </button>
        {allocErr && (
          <p role="alert" className="text-xs text-danger">
            {allocErr}
          </p>
        )}
        {perUnit && (
          <ul className="text-[11px] text-ink-soft space-y-0.5" aria-label="Tannarx taqsimoti">
            {valid.map((l, i) =>
              l.cost != null ? (
                <li key={i} className="tabular-nums">
                  {l.label}: {formatMoney(l.cost, l.currency)} + {formatMoney(Math.round(perUnit![i]! * 100) / 100, l.currency)} = <b className="text-ink">{formatMoney(Math.round((l.cost + perUnit![i]!) * 100) / 100, l.currency)}</b> (birligiga)
                </li>
              ) : null
            )}
          </ul>
        )}
      </div>

      {canPay && (
        <div className="rounded-xl border border-border p-3 space-y-2">
          <p className="text-xs font-bold">To&apos;lov</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className={LABEL}>Qaysi hisobdan</label>
              <Select
                value={value.accountId}
                onChange={(v) => set({ accountId: v })}
                placeholder="To'lanmagan (hammasi qarz)"
                aria-label="To'lov hisobi"
                options={[{ value: "", label: "To'lanmagan (hammasi qarz)" }, ...accounts!.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))]}
              />
            </div>
            <div>
              <label className={LABEL}>To&apos;langan summa{account ? ` (${account.currency})` : ""}</label>
              <MoneyInput
                value={value.paid}
                onChange={(v) => set({ paid: v })}
                currency={account?.currency}
                ariaLabel="To'langan summa"
                disabled={!value.accountId}
                className={INPUT}
              />
            </div>
          </div>
          {value.accountId && !hasSupplier && paid > 0 && <p className="text-xs text-danger">To&apos;lov uchun yetkazib beruvchini tanlang</p>}
          {goodsCur.length === 1 && hasSupplier && (
            <p className="text-[11px] text-ink-soft tabular-nums">
              Tovar jami: {formatMoney(goods[goodsCur[0]!]!, goodsCur[0]!)}
              {paid > 0 && account?.currency === goodsCur[0] ? ` - yetkazib beruvchiga qarz qoladi: ${formatMoney(debtLeft(goods[goodsCur[0]!]!, paid), goodsCur[0]!)}` : " - to'lanmagan qismi yetkazib beruvchiga qarz bo'ladi"}
            </p>
          )}
          {value.accountId && value.extras.length > 0 && (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" className="accent-primary" checked={value.extrasPaid} onChange={(e) => set({ extrasPaid: e.target.checked })} />
              Qo&apos;shimcha xarajatlar ham shu hisobdan to&apos;landi (Moliyaga chiqim yoziladi)
            </label>
          )}
        </div>
      )}
    </div>
  );
}
