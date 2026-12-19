"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Modal from "@/components/modal";
import MoneyInput from "@/components/money-input";
import { toast } from "@/components/toast";
import { cn, formatMoney } from "@/lib/utils";
import { round2 } from "@/lib/finance-core";
import { Field, inputClass, postJson } from "./ui";

// Balansni to'g'rilash: Hisoblar jadvali va hisob sahifasi uchun bitta oyna.
// Haqiqiy qoldiq manfiy bo'lishi mumkin (kassa minusda).
export default function AdjustBalanceDialog({
  open,
  onClose,
  account,
}: {
  open: boolean;
  onClose: () => void;
  account: { id: string; name: string; currency: string; balance: number };
}) {
  if (!open) return null;
  return <AdjustForm key={account.id} onClose={onClose} account={account} />;
}

function AdjustForm({ onClose, account }: { onClose: () => void; account: { id: string; name: string; currency: string; balance: number } }) {
  const router = useRouter();
  const [actual, setActual] = useState(String(account.balance));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);

  const diff = round2((Number(actual) || 0) - account.balance);

  async function adjust() {
    if (busyRef.current) return;
    if (diff === 0) return setError("Farq yo'q: haqiqiy qoldiq tizimdagi balansga teng");
    busyRef.current = true;
    setSaving(true);
    setError("");
    try {
      await postJson(`/api/accounts/${account.id}/adjust`, { actualBalance: Number(actual) || 0, note: note.trim() || undefined });
      toast.success(`${account.name}: balans to'g'rilandi (${diff > 0 ? "+" : ""}${formatMoney(diff, account.currency)})`);
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik yuz berdi");
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Balansni to'g'rilash"
      size="sm"
      busy={saving}
      dirty={actual !== String(account.balance) || !!note}
      onSubmit={adjust}
      footer={
        <div className="w-full space-y-2">
          {error && (
            <p className="text-sm text-danger text-left" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-2">
            {diff === 0 && <span className="text-xs text-ink-soft mr-auto">Farq yo&apos;q</span>}
            <button type="button" className="btn-soft" onClick={onClose} disabled={saving}>
              Bekor qilish
            </button>
            <button type="submit" className="btn-primary" aria-busy={saving} disabled={saving || diff === 0}>
              To&apos;g&apos;rilash
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm">
          <b>{account.name}</b>: tizimdagi balans <b>{formatMoney(account.balance, account.currency)}</b>. Haqiqatda qancha pul borligini
          kiriting - farq alohida &quot;Balansni to&apos;g&apos;rilash&quot; operatsiyasi bo&apos;lib yoziladi.
        </p>
        <Field label={`Haqiqiy qoldiq (${account.currency})`}>
          <MoneyInput value={actual} onChange={setActual} currency={account.currency} allowNegative className={inputClass} autoFocus />
        </Field>
        {diff !== 0 && (
          <p className={cn("text-sm font-semibold tabular-nums", diff > 0 ? "text-success" : "text-danger")}>
            Farq: {diff > 0 ? "+" : ""}
            {formatMoney(diff, account.currency)}
          </p>
        )}
        <Field label="Sababi">
          <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder="Masalan: inventarizatsiya" />
        </Field>
      </div>
    </Modal>
  );
}
