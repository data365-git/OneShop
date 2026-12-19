"use client";

import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import Modal from "@/components/modal";
import { formatMoney, formatQty } from "@/lib/utils";

export interface PosReceipt {
  shopName: string;
  shopPhone: string;
  shopAddress: string;
  orderId: string;
  orderNumber: string;
  createdAt: string;
  clientName: string;
  items: { name: string; quantity: number; unitPrice: number }[];
  subtotal: number;
  discount: number;
  discountPercent: number;
  total: number;
  payments: { account: string; amount: number }[];
  paid: number;
  debt: number;
}

function dt(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? "font-bold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums text-right">{value}</span>
    </div>
  );
}

/** 80mm kenglikdagi chek (ekranda ko'rinish ham, qog'ozga chiqish ham shu) */
function Paper({ r }: { r: PosReceipt }) {
  const m = (n: number) => formatMoney(n, "UZS");
  return (
    <div className="w-full max-w-[80mm] mx-auto bg-white text-black text-[12px] leading-snug font-mono p-2 space-y-2">
      <div className="text-center">
        <p className="font-bold text-sm">{r.shopName || "Do'kon"}</p>
        {r.shopAddress && <p>{r.shopAddress}</p>}
        {r.shopPhone && <p>{r.shopPhone}</p>}
      </div>
      <div className="border-t border-dashed border-black pt-1">
        <Row label="Chek" value={r.orderNumber} />
        <Row label="Sana" value={dt(r.createdAt)} />
        <Row label="Mijoz" value={r.clientName || "-"} />
      </div>
      <div className="border-t border-dashed border-black pt-1 space-y-1">
        {r.items.map((it, i) => (
          <div key={i}>
            <p className="break-words">{it.name}</p>
            <Row label={`${formatQty(it.quantity)} x ${m(it.unitPrice)}`} value={m(it.quantity * it.unitPrice)} />
          </div>
        ))}
      </div>
      <div className="border-t border-dashed border-black pt-1">
        {r.discount > 0 && (
          <>
            <Row label="Mahsulotlar" value={m(r.subtotal)} />
            <Row
              label={r.discountPercent > 0 ? `Chegirma (${r.discountPercent}%)` : "Chegirma"}
              value={`-${m(r.discount)}`}
            />
          </>
        )}
        <Row label="JAMI" value={m(r.total)} strong />
      </div>
      <div className="border-t border-dashed border-black pt-1">
        {r.payments.map((p, i) => (
          <Row key={i} label={p.account} value={m(p.amount)} />
        ))}
        {r.payments.length === 0 && <Row label="To'langan" value={m(0)} />}
        {r.debt > 0 && <Row label="Qarz qoldi" value={m(r.debt)} strong />}
      </div>
      <p className="text-center pt-1">Xaridingiz uchun rahmat!</p>
    </div>
  );
}

export default function ReceiptModal({ receipt, onClose }: { receipt: PosReceipt; onClose: () => void }) {
  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="Chek"
        subtitle="Sotuv yakunlandi"
        size="sm"
        footer={
          <>
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
              Yopish
            </button>
            <button type="button" data-autofocus onClick={() => window.print()} className="btn-primary">
              <Printer size={14} aria-hidden /> Chop etish
            </button>
          </>
        }
      >
        <div className="border border-border rounded-xl bg-white overflow-hidden">
          <Paper r={receipt} />
        </div>
      </Modal>
      {/* Chop etishda faqat shu nusxa chiqadi: sahifaning qolgan qismi yashiriladi */}
      {createPortal(
        <div className="pos-receipt-print">
          <Paper r={receipt} />
        </div>,
        document.body
      )}
      <style>{`
        .pos-receipt-print { display: none; }
        @media print {
          @page { size: 80mm auto; margin: 0; }
          body > *:not(.pos-receipt-print) { display: none !important; }
          .pos-receipt-print { display: block !important; width: 80mm; }
        }
      `}</style>
    </>
  );
}
