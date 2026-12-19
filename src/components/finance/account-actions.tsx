"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Scale, Settings2 } from "lucide-react";
import type { FinanceOptions } from "@/lib/finance-options";
import PaymentModal, { type PaymentKind } from "./payment-modal";
import AdjustBalanceDialog from "./adjust-balance-dialog";

// Hisob sahifasi sarlavhasidagi amallar: shu hisob bilan Kirim / Chiqim /
// Ko'chirish, balansni to'g'rilash (faqat boshqaruvchi), hisobni tahrirlash
export default function AccountActions({
  options,
  accountId,
  accountName,
  currency,
  balance,
  isActive,
  canWrite,
  canManage,
  canAdjust = canManage,
}: {
  options: FinanceOptions;
  accountId: string;
  accountName: string;
  currency: string;
  balance: number;
  isActive: boolean;
  canWrite: boolean;
  canManage: boolean;
  /** `finance.adjust` - balansni to'g'rilash (standart: canManage) */
  canAdjust?: boolean;
}) {
  const [kind, setKind] = useState<PaymentKind | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {canWrite && isActive && (
          <>
            <button type="button" className="btn-primary" onClick={() => setKind("IN")}>
              <ArrowDownLeft size={15} aria-hidden /> Kirim
            </button>
            <button type="button" className="btn-soft" onClick={() => setKind("OUT")}>
              <ArrowUpRight size={15} className="text-danger" aria-hidden /> Chiqim
            </button>
            {options.accounts.filter((a) => a.isActive).length >= 2 && (
              <button type="button" className="btn-soft" onClick={() => setKind("TRANSFER")}>
                <ArrowLeftRight size={15} aria-hidden /> Ko&apos;chirish
              </button>
            )}
          </>
        )}
        {canAdjust && (
          <button type="button" className="btn-soft" onClick={() => setAdjusting(true)}>
            <Scale size={15} aria-hidden /> Balansni to&apos;g&apos;rilash
          </button>
        )}
        {canWrite && (
          <Link href={`/moliya/hisoblar?edit=${accountId}`} className="btn-soft" title="Shu hisobni tahrirlash, arxivlash">
            <Settings2 size={15} aria-hidden /> Hisobni tahrirlash
          </Link>
        )}
      </div>
      <PaymentModal
        open={kind !== null}
        onClose={() => setKind(null)}
        options={options}
        defaultKind={kind ?? "IN"}
        preset={{ kind: kind ?? "IN", accountId }}
      />
      <AdjustBalanceDialog
        open={adjusting}
        onClose={() => setAdjusting(false)}
        account={{ id: accountId, name: accountName, currency, balance }}
      />
    </>
  );
}
