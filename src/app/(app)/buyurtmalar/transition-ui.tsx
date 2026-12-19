"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Label, RequiredMark } from "@/components/field";
import type { Currency, OrderStatus, OrderType } from "@prisma/client";
import Modal from "@/components/modal";
import { useDialog } from "@/components/use-dialog";
import { orderStatusLabel } from "@/lib/labels";
import { canTransition, debtConfirmText, debtToAcknowledge } from "@/lib/state-machine";
import { useDeliveryPrompt } from "./delivery-modal";
import { formatMoney } from "@/lib/utils";
import { toast } from "@/components/toast";
import { CANCEL_REASON_OTHER } from "@/lib/order-cancel";

interface ReasonOpt {
  code: string;
  label: string;
}

// Sabablar katalogi bir marta yuklanadi (kanban va tafsilot bir xil oynadan foydalanadi)
let reasonsCache: ReasonOpt[] | null = null;

// Oddiy oldinga/orqaga o'tishda tasdiq so'ralmaydi (kuniga yuzlab marta bo'ladi).
// Tasdiq faqat qaytib bo'lmaydigan yoki oqibatli o'tishlarda: yakunlash, bekor qilish, qayta tiklash.
const FINAL_STAGES: OrderStatus[] = ["YAKUNLANDI", "DELIVERED"];

export interface TransitionTarget {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  type: OrderType;
  paidAmount: number;
  currency: Currency;
  /** Kelishilgan jami summa (to'lov-bosqich qoidasi uchun) */
  total?: number;
}

// Yetkazish oynasi chiqadigan bosqichlar (OS-181)
const DELIVERY_STAGES: OrderStatus[] = ["YETKAZILMOQDA", "DELIVERED"];

/** Bosqich o'zgartirish: tasdiq (bekor qilishda sabab bilan), so'rov, ogohlantirish. */
export function useOrderTransition() {
  const { confirm, alert, Dialog } = useDialog();
  const { askDelivery, DeliveryDialog } = useDeliveryPrompt();
  const [cancel, setCancel] = useState<TransitionTarget | null>(null);
  const [reasonCode, setReasonCode] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [reasons, setReasons] = useState<ReasonOpt[]>(reasonsCache ?? []);
  const [reasonsError, setReasonsError] = useState(false);
  const resolver = useRef<((r: string | null) => void) | null>(null);
  /** Oxirgi bekor qilish: sabab kodi va izoh (send() serverga shu bilan yuboradi) */
  const lastCancel = useRef<{ reasonCode: string; reasonNote: string } | null>(null);

  useEffect(() => {
    if (!cancel || reasonsCache) return;
    let live = true;
    fetch("/api/cancel-reasons")
      .then((r) => r.json())
      .then((d) => {
        if (!live) return;
        if (d?.ok) {
          reasonsCache = d.data.reasons as ReasonOpt[];
          setReasons(reasonsCache);
        } else setReasonsError(true);
      })
      .catch(() => live && setReasonsError(true));
    return () => {
      live = false;
    };
  }, [cancel]);

  const closeCancel = useCallback((r: string | null) => {
    resolver.current?.(r);
    resolver.current = null;
    setCancel(null);
  }, []);

  /** Foydalanuvchidan tasdiq oladi. null - rad etdi; aks holda {reason?} */
  const ask = useCallback(
    async (o: TransitionTarget, to: OrderStatus): Promise<{ reason?: string; acknowledgeDebt?: boolean } | null> => {
      if (to === "CANCELLED") {
        const r = await new Promise<string | null>((resolve) => {
          setReasonCode("");
          setNote("");
          setError("");
          setReasonsError(false);
          resolver.current = resolve;
          setCancel(o);
        });
        // Matn (tarix/toast uchun) + kod va izoh alohida: send() ularni serverga yuboradi
        return r === null ? null : { reason: r };
      }
      if (o.status === "CANCELLED") {
        const ok = await confirm(
          `"${o.orderNumber}" buyurtmasi "${orderStatusLabel[to]}" bosqichiga qayta tiklanadi. Bekor qilishda qaytarilgan pul qayta kassaga tushmaydi - to'lovni qaytadan qabul qilishingiz kerak.`,
          { danger: false, title: "Buyurtmani qayta tiklash", confirmLabel: "Qayta tiklash" }
        );
        return ok ? {} : null;
      }
      // OS-182: "Yakunlandi"da to'lanmagan qoldiq bo'lsa - aniq tasdiq (server ham talab qiladi)
      if (o.total !== undefined) {
        const debt = debtToAcknowledge(o.type, to, { total: o.total, paid: o.paidAmount });
        if (debt > 0) {
          const ok = await confirm(debtConfirmText(debt, o.currency === "UZS" ? "so'm" : o.currency), {
            danger: false,
            title: "To'lanmagan qoldiq bor",
            confirmLabel: "Baribir yakunlayman",
          });
          return ok ? { acknowledgeDebt: true } : null;
        }
      }
      // OS-181: yetkazishga o'tishda haydovchi/manzil/yo'l kira oynasi
      if (o.type !== "POS" && DELIVERY_STAGES.includes(to)) {
        if (!(await askDelivery(o.id, o.orderNumber))) return null;
      }
      if (!FINAL_STAGES.includes(to)) return {};
      const ok = await confirm(
        `"${o.orderNumber}" buyurtmasi "${orderStatusLabel[to]}" bosqichiga o'tkazilsinmi?`,
        { danger: false, title: "Bosqichni o'zgartirish", confirmLabel: "O'tkazish" }
      );
      return ok ? {} : null;
    },
    [confirm, askDelivery]
  );

  /**
   * Serverga yuboradi; xatoni o'zi ko'rsatadi. true - muvaffaqiyatli.
   * `undo` berilsa va qaytish state-machine bo'yicha ruxsat etilgan bo'lsa
   * (oddiy bosqich, bekor qilish/yakunlash/tiklash emas), toastda "Qaytarish" chiqadi.
   */
  const send = useCallback(
    async (
      id: string,
      to: OrderStatus,
      why?: string,
      undo?: { from: OrderStatus; fromStageId?: string | null; type: OrderType; onUndone?: () => void },
      /** Kanban ustuni (tizim ustuni bo'lsa null/berilmaydi) */
      stageId?: string | null,
      /** OS-182: to'lanmagan qoldiq bilan yakunlash tasdiqlangan */
      acknowledgeDebt?: boolean
    ): Promise<boolean> => {
      const post = async (target: OrderStatus, reasonText?: string, toStage?: string | null): Promise<boolean> => {
        try {
          const res = await fetch(`/api/orders/${id}/transition`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              to: target,
              reason: reasonText,
              stageId: toStage ?? undefined,
              acknowledgeDebt: acknowledgeDebt || undefined,
              ...(target === "CANCELLED" && lastCancel.current
                ? { reasonCode: lastCancel.current.reasonCode, reasonNote: lastCancel.current.reasonNote || undefined }
                : {}),
            }),
          });
          const data = await res.json().catch(() => null);
          if (!data?.ok) {
            alert(data?.error?.message ?? "Bosqichni o'zgartirib bo'lmadi");
            return false;
          }
          if (data.data?.shortageWarning) {
            alert(
              `Bosqich o'zgartirildi, lekin omborda yetishmaydi:\n\n${data.data.shortageWarning}`,
              "Ombor ogohlantirishi"
            );
          }
          return true;
        } catch {
          alert("Server bilan ulanib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.");
          return false;
        }
      };

      if (!(await post(to, why, stageId))) return false;
      if (to === "CANCELLED") lastCancel.current = null;

      const from = undo?.from;
      const canUndo =
        !!undo &&
        !!from &&
        to !== "CANCELLED" &&
        from !== "CANCELLED" &&
        !FINAL_STAGES.includes(to) &&
        canTransition(undo.type, to, from);
      const msg = to === "CANCELLED" ? "Buyurtma bekor qilindi" : `Bosqich o'zgardi: ${orderStatusLabel[to]}`;
      if (canUndo && undo && from) {
        toast.success(msg, {
          action: {
            label: "Qaytarish",
            onClick: () => {
              void post(from, undefined, undo.fromStageId).then((ok) => {
                if (!ok) return;
                toast.success(`Bosqich qaytarildi: ${orderStatusLabel[from]}`);
                undo.onUndone?.();
              });
            },
          },
        });
      } else {
        toast.success(msg);
      }
      return true;
    },
    [alert]
  );

  const Dialogs = (
    <>
      {Dialog}
      {DeliveryDialog}
      <Modal
        open={!!cancel}
        onClose={() => closeCancel(null)}
        title="Buyurtmani bekor qilish"
        subtitle={cancel?.orderNumber}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-soft" onClick={() => closeCancel(null)}>
              Orqaga
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                if (!reasonCode) {
                  setError("Bekor qilish sababini ro'yxatdan tanlang");
                  return;
                }
                if (reasonCode === CANCEL_REASON_OTHER && note.trim().length < 3) {
                  setError("\"Boshqa\" sababni tanlasangiz, izohda sababni yozing");
                  return;
                }
                lastCancel.current = { reasonCode, reasonNote: note.trim() };
                const label = reasons.find((r) => r.code === reasonCode)?.label ?? reasonCode;
                closeCancel(note.trim() ? `${label}: ${note.trim()}` : label);
              }}
            >
              Buyurtmani bekor qilish
            </button>
          </div>
        }
      >
        {cancel && (
          <div className="space-y-3 text-[13px]">
            <ul className="list-disc pl-5 space-y-1 text-ink-soft">
              <li>Tovar (yoki xomashyo) ombordan olingan bo&apos;lsa - omborga qaytariladi.</li>
              {cancel.paidAmount > 0 ? (
                <li>
                  Qabul qilingan{" "}
                  <b className="text-ink tabular-nums">{formatMoney(cancel.paidAmount, cancel.currency)}</b>{" "}
                  to&apos;lov o&apos;sha hisoblardan qaytariladi (chiqim operatsiyasi yoziladi).
                </li>
              ) : (
                <li>To&apos;lov olinmagan - pul qaytarilmaydi.</li>
              )}
              <li>Buyurtma mijoz qarzidan chiqadi. Keyin uni &laquo;Qayta tiklash&raquo; mumkin.</li>
            </ul>
            <fieldset aria-invalid={!!error && !reasonCode}>
              <legend className="block text-xs font-bold text-ink-soft mb-1">Sabab <RequiredMark /></legend>
              {reasonsError && (
                <p role="alert" className="text-xs text-danger mb-1">
                  Sabablar ro&apos;yxatini yuklab bo&apos;lmadi. Oynani yopib, qayta oching.
                </p>
              )}
              {reasons.length === 0 && !reasonsError && <p className="text-xs text-ink-soft">Yuklanmoqda...</p>}
              <div className="grid grid-cols-1 gap-1.5">
                {reasons.map((r) => (
                  <label
                    key={r.code}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer text-sm ${
                      reasonCode === r.code ? "border-primary bg-primary/5 font-semibold" : "border-border bg-panel hover:border-primary/40"
                    }`}
                  >
                    <input
                      type="radio"
                      name="cancel-reason"
                      value={r.code}
                      checked={reasonCode === r.code}
                      onChange={() => {
                        setReasonCode(r.code);
                        setError("");
                      }}
                      className="accent-[var(--primary)]"
                    />
                    {r.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block">
              <Label required={reasonCode === CANCEL_REASON_OTHER} className="block text-xs font-bold text-ink-soft mb-1">Izoh</Label>
              <textarea
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setError("");
                }}
                rows={2}
                maxLength={500}
                className="w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm"
                placeholder={reasonCode === CANCEL_REASON_OTHER ? "Sababni yozing" : "Ixtiyoriy: qo'shimcha tushuntirish"}
              />
            </label>
            {error && <p role="alert" className="text-xs text-danger">{error}</p>}
          </div>
        )}
      </Modal>
    </>
  );

  return { ask, send, alert, confirm, Dialogs };
}
