"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { History, Plus, Wallet } from "lucide-react";
import ClickableRow from "@/components/clickable-row";
import Modal from "@/components/modal";
import SearchSelect from "@/components/search-select";
import Select from "@/components/select";
import MoneyInput from "@/components/money-input";
import EmptyState from "@/components/empty-state";
import { toast } from "@/components/toast";
import { formatMoney } from "@/lib/utils";
import { formatDebt, type DebtByCurrency } from "@/lib/debts";
import { CREDITOR_TYPES, type DebtRow } from "@/lib/finance-core";
import type { FinanceOptions } from "@/lib/finance-options";
import PaymentModal, { type PaymentPreset } from "./payment-modal";
import { Field, inputClass, postJson } from "./ui";

// Qarzdorliklar jadvali. Debitor: "To'lov qabul qilish" - to'lov oynasi mijoz
// bilan ochiladi (buyurtmani oynaning o'zida tanlanadi). Kreditor: "To'lash" -
// chiqim oynasi shu kontragent bilan ochiladi; "Qarz yozish" - qarzimiz oshdi.
export default function DebtsTable({
  kind,
  rows,
  options,
  canWrite,
  filtered,
}: {
  kind: "debtors" | "creditors";
  rows: DebtRow[];
  options: FinanceOptions;
  canWrite: boolean;
  /** Qidiruv / filtr faol - bo'sh holat matni shunga qarab */
  filtered: boolean;
}) {
  const [preset, setPreset] = useState<PaymentPreset | null>(null);
  const isDebtors = kind === "debtors";

  function openPayment(r: DebtRow) {
    const cur = Object.entries(r.debt).sort((a, b) => b[1] - a[1])[0];
    setPreset({
      kind: isDebtors ? "IN" : "OUT",
      counterpartyId: r.id,
      counterpartyName: r.name,
      counterpartyType: isDebtors ? "CLIENT" : null,
      currency: cur?.[0],
      // Bitta valyuta bo'lsa va (debitorda) bitta buyurtma bo'lsa - summa qarzga teng
      amount: Object.keys(r.debt).length === 1 && (!isDebtors || r.orders === 1) ? cur?.[1] : undefined,
      description: isDebtors ? "Qarz to'lovi" : "Qarzni to'lash",
      lockKind: true,
      showReceipt: isDebtors,
      debt: { byCurrency: r.debt as Record<string, number>, orders: isDebtors ? r.orders : undefined },
      title: isDebtors ? `To'lov qabul qilish - ${r.name}` : `To'lash - ${r.name}`,
    });
  }

  return (
    <>
      {rows.length === 0 ? (
        <EmptyState
          title={filtered ? undefined : isDebtors ? "Qarzdor mijoz yo'q" : "Biz hech kimga qarzdor emasmiz"}
          message={filtered ? undefined : isDebtors ? "Mijozlarning to'lanmagan buyurtmalari shu yerda chiqadi" : "Qarz yozilgan yetkazib beruvchilar shu yerda chiqadi"}
          resetHref={filtered ? "/moliya/qarzdorliklar" : undefined}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-page-table={`qarzdorliklar-${kind}`}>
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left px-4 py-3">{isDebtors ? "Mijoz" : "Kontragent"}</th>
                {isDebtors && <th className="text-right px-4 py-3">Buyurtmalar</th>}
                <th className="text-right px-4 py-3">Qarz</th>
                <th className="text-right px-4 py-3">
                  <span className="sr-only">Amallar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <ClickableRow key={r.id} href={r.href} className="border-b border-border/50 hover:bg-panel-2">
                  <td className="px-4 py-2.5">
                    <Link href={r.href} className="font-semibold text-ink hover:text-primary hover:underline">
                      {r.name}
                    </Link>
                    {r.phone && <span className="block text-xs text-ink-soft">{r.phone}</span>}
                  </td>
                  {isDebtors && <td className="px-4 py-2.5 text-right tabular-nums text-ink-soft">{r.orders} ta</td>}
                  <td
                    className={`px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-bold ${isDebtors ? "text-success" : "text-danger"}`}
                  >
                    {formatDebt(r.debt as DebtByCurrency)}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <Link
                        href={`/moliya/tranzaksiyalar?counterparty=${r.id}`}
                        title="Shu kontragent bilan barcha to'lovlar"
                        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold text-ink-soft hover:bg-panel-2 hover:text-ink"
                      >
                        <History size={14} aria-hidden /> To&apos;lovlar
                      </Link>
                      {canWrite && (
                        <button type="button" onClick={() => openPayment(r)} className="btn-soft !py-1.5 !px-3 text-xs">
                          <Wallet size={14} aria-hidden /> {isDebtors ? "To'lov qabul qilish" : "To'lash"}
                        </button>
                      )}
                    </div>
                  </td>
                </ClickableRow>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PaymentModal
        open={!!preset}
        onClose={() => setPreset(null)}
        options={options}
        defaultKind={isDebtors ? "IN" : "OUT"}
        preset={preset}
      />
    </>
  );
}

/** "Qarz yozish": kreditorga qarzimiz oshdi (tovar nasiyaga olindi, qarz olindi) */
export function AddCreditorDebtButton({ options }: { options: FinanceOptions }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [counterpartyId, setCounterpartyId] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("UZS");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);

  const parties = options.counterparties.filter((c) => (CREDITOR_TYPES as readonly string[]).includes(c.type));

  async function save() {
    if (busyRef.current) return;
    setError("");
    if (!counterpartyId) return setError("Kontragentni tanlang");
    if (!(Number(amount) > 0)) return setError("Summani kiriting");
    busyRef.current = true;
    setSaving(true);
    try {
      await postJson("/api/moliya/kreditorlar", { counterpartyId, amount: Number(amount), currency, note: note.trim() || undefined });
      const name = parties.find((c) => c.id === counterpartyId)?.name ?? "Kontragent";
      toast.success(`Qarz yozildi: ${name} - ${formatMoney(Number(amount), currency)}`);
      setOpen(false);
      setCounterpartyId("");
      setAmount("");
      setNote("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik yuz berdi");
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" className="btn-soft" onClick={() => setOpen(true)}>
        <Plus size={15} aria-hidden /> Qarz yozish
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Qarz yozish"
        subtitle="Yetkazib beruvchi yoki qarz beruvchiga qarzimiz oshdi. To'lov qilinganda qarz o'zi kamayadi."
        size="sm"
        busy={saving}
        dirty={!!counterpartyId || !!amount || !!note}
        onSubmit={save}
        footer={
          <div className="w-full space-y-2">
            {error && (
              <p className="text-sm text-danger text-left" role="alert">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-soft" onClick={() => setOpen(false)} disabled={saving}>
                Bekor qilish
              </button>
              <button type="submit" className="btn-primary" aria-busy={saving} disabled={saving}>
                Saqlash
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <Field
            label="Kontragent"
            required
            hint={
              parties.length === 0 ? (
                <>
                  Avval{" "}
                  <Link href="/kontragentlar" className="text-primary font-semibold hover:underline">
                    Kontragentlar
                  </Link>{" "}
                  bo&apos;limida yetkazib beruvchi qo&apos;shing
                </>
              ) : undefined
            }
          >
            <SearchSelect
              value={counterpartyId}
              onChange={setCounterpartyId}
              options={parties.map((c) => ({ value: c.id, label: c.name }))}
              placeholder="Yetkazib beruvchi / qarz beruvchi"
              ariaLabel="Kontragent"
            />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Summa" required className="col-span-2">
              <MoneyInput value={amount} onChange={setAmount} currency={currency} placeholder={`0 ${currency}`} className={inputClass} ariaLabel="Summa" />
            </Field>
            <Field label="Valyuta">
              <Select
                value={currency}
                onChange={setCurrency}
                options={["UZS", "USD", "EUR", "RUB"].map((c) => ({ value: c, label: c }))}
              />
            </Field>
          </div>
          <Field label="Izoh">
            <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder="Masalan: nasiyaga olingan tovar" />
          </Field>
        </div>
      </Modal>
    </>
  );
}
