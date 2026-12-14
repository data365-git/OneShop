"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Info } from "lucide-react";
import { isTopLayer, lockScroll, useFocusTrap } from "./use-focus-trap";

export interface ConfirmOptions {
  /** Qizil (xavfli) tugma - standart: true */
  danger?: boolean;
  /** Oyna sarlavhasi, masalan «Mahsulotni o'chirish» */
  title?: string;
  /** Tasdiq tugmasi matni, masalan «O'chirish» */
  confirmLabel?: string;
  cancelLabel?: string;
}

type DialogState =
  | ({ kind: "confirm"; message: string; resolve: (v: boolean) => void } & ConfirmOptions)
  | { kind: "alert"; message: string; title?: string };

// Brauzerning window.confirm()/alert() o'rniga - ular ba'zi mobil
// brauzerlarda ishonchsiz ishlaydi va saytga mos ko'rinmaydi. Har bir
// komponent o'zining useDialog() nusxasini oladi va <Dialog />ni bir marta
// render qiladi.
//
// O'chirishda doim: confirm("Aniq o'chirmoqchimisiz? ...", { title, confirmLabel: "O'chirish" })
export function useDialog() {
  const [state, setStateRaw] = useState<DialogState | null>(null);
  // Joriy holat nusxasi faqat hodisa ichida yangilanadi (render paytida emas)
  const stateRef = useRef<DialogState | null>(null);
  const setState = useCallback((next: DialogState | null) => {
    stateRef.current = next;
    setStateRaw(next);
  }, []);

  const confirm = useCallback((message: string, opts?: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      // Oldingi ochiq tasdiq javobsiz osilib qolmasin
      const prev = stateRef.current;
      if (prev?.kind === "confirm") prev.resolve(false);
      setState({ kind: "confirm", message, danger: opts?.danger ?? true, ...opts, resolve });
    });
  }, [setState]);

  const alert = useCallback((message: string, title?: string) => {
    const prev = stateRef.current;
    if (prev?.kind === "confirm") prev.resolve(false);
    setState({ kind: "alert", message, title });
  }, [setState]);

  const close = useCallback((result?: boolean) => {
    const cur = stateRef.current;
    if (cur?.kind === "confirm") cur.resolve(!!result);
    setState(null);
  }, [setState]);

  // Komponent yopilsa ham va'da osilib qolmasin
  useEffect(() => () => {
    const cur = stateRef.current;
    if (cur?.kind === "confirm") cur.resolve(false);
  }, []);

  const Dialog = !state ? null : <DialogView state={state} onClose={close} />;

  return { confirm, alert, Dialog };
}

function DialogView({ state, onClose }: { state: DialogState; onClose: (r?: boolean) => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const isConfirm = state.kind === "confirm";
  const danger = isConfirm && state.danger !== false;
  const titleId = useId();
  const msgId = useId();

  // Xavfli tasdiqda boshlang'ich fokus «Bekor qilish»da: tasodifiy Enter
  // (yoki ikki marta bosilgan Enter) hech narsani o'chirib yubormaydi
  useFocusTrap(boxRef, true, { initialFocus: danger ? cancelRef : okRef });

  useEffect(() => {
    const unlock = lockScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTopLayer(boxRef.current)) {
        e.preventDefault();
        onClose(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unlock();
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const title = state.title;
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim backdrop-blur-xs p-4 overscroll-contain text-left"
      onClick={() => onClose(false)}
      role="presentation"
      data-no-row-click
    >
      <div
        ref={boxRef}
        role="alertdialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : isConfirm ? "Tasdiqlash" : "Xabar"}
        aria-describedby={msgId}
        className="bg-panel border border-border rounded-2xl p-6 max-w-sm w-full shadow-pop animate-fadeIn outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 mb-5">
          <div
            className={`shrink-0 w-9 h-9 rounded-xl flex items-center justify-center ${
              danger ? "bg-rose-50 text-danger" : "bg-accent-soft text-primary"
            }`}
          >
            {danger ? <AlertTriangle size={18} /> : <Info size={18} />}
          </div>
          <div className="min-w-0 pt-0.5">
            {title && (
              <h3 id={titleId} className="text-[15px] font-bold text-ink mb-1">
                {title}
              </h3>
            )}
            <p id={msgId} className="text-sm text-ink-soft whitespace-pre-line break-words">
              {state.message}
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          {isConfirm && (
            <button ref={cancelRef} type="button" onClick={() => onClose(false)} className="btn-soft">
              {state.cancelLabel ?? "Bekor qilish"}
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            onClick={() => onClose(true)}
            className={
              danger
                ? "inline-flex items-center justify-center h-9 px-4 rounded-xl text-sm font-semibold text-white bg-danger hover:opacity-90"
                : "btn-primary"
            }
          >
            {isConfirm ? state.confirmLabel ?? "Ha, davom etish" : "Tushunarli"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
