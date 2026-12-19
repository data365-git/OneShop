"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Wallet } from "lucide-react";
import { toast } from "@/components/toast";
import Select from "@/components/select";
import Modal from "@/components/modal";
import { formatMoney } from "@/lib/utils";
import PaymentModal from "@/components/finance/payment-modal";
import type { FinanceOptions } from "@/lib/finance-options";

/**
 * Sarlavhadagi amallar: faqat "Tahrirlash". "O'chirish" yo'q: buyurtma o'chirilmaydi,
 * "Bekor qilish" (bosqich qatorida, sabab bilan) ishlatiladi - yozuv, pul va ombor izi saqlanadi.
 */
export function OrderActions({
  orderId,
  cancelled,
  canWrite,
}: {
  orderId: string;
  cancelled: boolean;
  canWrite: boolean;
}) {
  if (!canWrite || cancelled) return null;
  return (
    <Link href={`/buyurtmalar/${orderId}/tahrirlash`} className="btn-soft h-8 px-3 text-xs">
      <Pencil size={14} aria-hidden /> Tahrirlash
    </Link>
  );
}

/** Buyurtma ma'lumotidagi xarajatni Moliyaga "Chiqim" sifatida yozish (forma oldindan to'ldirilgan) */
export function ExpenseToFinance({
  options,
  label,
  amount,
  description,
}: {
  options: FinanceOptions;
  label: string;
  amount: number;
  description: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-soft h-8 px-3 text-xs" onClick={() => setOpen(true)}>
        <Wallet size={14} aria-hidden /> {label}
      </button>
      <PaymentModal
        open={open}
        onClose={() => setOpen(false)}
        options={options}
        defaultKind="OUT"
        preset={{ kind: "OUT", amount, description, title: "Xarajatni Moliyaga yozish" }}
      />
    </>
  );
}

/**
 * Kompaniya hisobiga qilingan xarajatni Moliyaga chiqim sifatida yozish: bir bosishli tasdiq.
 * Hisobni tanlab "Yozish" bosiladi - server chiqim, balans va kontragent xarajatini bitta tranzaksiyada yozadi.
 */
export function BookExpense({
  orderId,
  itemId,
  label,
  amount,
  currency,
  paidTo,
  accounts,
}: {
  orderId: string;
  itemId: string;
  label: string;
  amount: number;
  currency: string;
  paidTo: string | null;
  accounts: { id: string; name: string; currency: string; balance: number }[];
}) {
  const router = useRouter();
  const usable = accounts.filter((a) => a.currency === currency);
  const [open, setOpen] = useState(false);
  const [accountId, setAccountId] = useState(usable[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const acc = usable.find((a) => a.id === accountId);

  async function book() {
    if (busy) return;
    if (!accountId) {
      setErr("Pul chiqadigan hisobni tanlang");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(`/api/orders/${orderId}/expenses/${itemId}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId }),
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) {
        setErr(data?.error?.message ?? "Moliyaga yozib bo'lmadi");
        return;
      }
      toast.success(`${label} Moliyaga chiqim sifatida yozildi`);
      setOpen(false);
      router.refresh();
    } catch {
      setErr("Server bilan ulanib bo'lmadi. Qayta urinib ko'ring.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn-soft h-8 px-3 text-xs" onClick={() => setOpen(true)}>
        <Wallet size={14} aria-hidden /> Moliyaga yozish
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Xarajatni Moliyaga yozish"
        subtitle={`${label}${paidTo ? ` - ${paidTo}` : ""}`}
        size="sm"
        busy={busy}
        onSubmit={book}
        footer={
          <>
            <button type="button" className="btn-soft" disabled={busy} onClick={() => setOpen(false)}>
              Orqaga
            </button>
            <button type="submit" className="btn-primary" aria-busy={busy} disabled={busy || usable.length === 0}>
              {busy ? "Yozilmoqda…" : `Yozish: ${formatMoney(amount, currency)}`}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <p className="text-ink-soft">
            Chiqim Moliyaga yoziladi, tanlangan hisobdan {formatMoney(amount, currency)} ayriladi
            {paidTo ? `, "${paidTo}" hisobiga xarajat sifatida qayd etiladi` : ""}.
          </p>
          <div>
            <label className="block text-xs font-bold text-ink-soft mb-1">Qaysi hisobdan *</label>
            {usable.length === 0 ? (
              <p role="alert" className="text-danger text-xs">
                {currency} valyutasida faol hisob yo&apos;q. Avval Moliyada hisob oching.
              </p>
            ) : (
              <Select
                value={accountId}
                onChange={(v) => {
                  setAccountId(v);
                  setErr("");
                }}
                options={usable.map((a) => ({ value: a.id, label: `${a.name} (${formatMoney(a.balance, a.currency)})` }))}
              />
            )}
            {acc && acc.balance < amount && (
              <p className="text-xs text-warning mt-1">Hisobda mablag&apos; yetarli emas - chiqim rad etiladi.</p>
            )}
          </div>
          {err && <p role="alert" className="text-xs text-danger">{err}</p>}
        </div>
      </Modal>
    </>
  );
}
