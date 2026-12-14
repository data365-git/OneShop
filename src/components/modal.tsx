"use client";

import { useEffect, useId, useRef, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDialog } from "./use-dialog";
import { isTopLayer, lockScroll, useFocusTrap } from "./use-focus-trap";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Sarlavha ostidagi kichik izoh */
  subtitle?: string;
  children: React.ReactNode;
  /** Pastki tugmalar qatori (Saqlash / Bekor qilish) - doim ko'rinib turadi */
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  /** Saqlanmoqda: Esc, orqa fon va × oynani yopmaydi */
  busy?: boolean;
  /** Forma o'zgargan: Esc / orqa fon bosilganda avval so'raladi */
  dirty?: boolean;
  /**
   * Berilsa - oyna ichi (tugmalar qatori bilan) <form> bo'ladi: Enter
   * yuboradi (textarea'da Enter - yangi qator). Pastki qatordagi asosiy
   * tugma `type="submit"`, qolganlari `type="button"` bo'lsin.
   */
  onSubmit?: () => void;
}

const sizes = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
};

const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

// Yagona oyna. Uzun forma ekrandan oshib ketsa ham ichi aylanadi,
// sarlavha va tugmalar joyida qoladi. Esc - yopadi. document.body ga
// chiqariladi (jadval katagi ichidagi text-right kabi uslublar o'tmaydi).
export default function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = "md",
  busy,
  dirty,
  onSubmit,
}: ModalProps) {
  const mounted = useMounted();
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { confirm, Dialog } = useDialog();

  // Hodisa ichida o'qiladigan so'nggi qiymatlar
  const latest = useRef({ onClose, busy, dirty, onSubmit, confirm });
  useEffect(() => {
    latest.current = { onClose, busy, dirty, onSubmit, confirm };
  });

  const active = open && mounted;
  useFocusTrap(panelRef, active);

  async function requestClose(source: "esc" | "backdrop" | "x") {
    const cur = latest.current;
    if (cur.busy) return;
    if (cur.dirty && source !== "x") {
      const ok = await cur.confirm("Kiritilgan ma'lumotlar saqlanmaydi. Yopilsinmi?", {
        title: "Oynani yopish",
        confirmLabel: "Yopish",
        cancelLabel: "Davom etish",
      });
      if (!ok) return;
    }
    latest.current.onClose();
  }

  useEffect(() => {
    if (!active) return;
    const unlock = lockScroll();
    const onKey = (e: globalThis.KeyboardEvent) => {
      // Ichidagi ochiq ro'yxat (Select, DatePicker) Esc'ni o'zi oladi;
      // tepada tasdiq oynasi bo'lsa - avval o'sha yopiladi
      if (e.key !== "Escape" || e.defaultPrevented || !isTopLayer(panelRef.current)) return;
      e.preventDefault();
      void requestClose("esc");
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unlock();
      window.removeEventListener("keydown", onKey);
    };
    // requestClose faqat `latest` ref'dan o'qiydi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);


  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Portal ichidagi submit React daraxti bo'ylab tashqi <form>ga chiqmasin
    e.stopPropagation();
    if (latest.current.busy) return;
    latest.current.onSubmit?.();
  }

  // Enter - yuborish (textarea, tugma va ochiq ro'yxatlardan tashqari)
  function handleFormKey(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key !== "Enter" || e.defaultPrevented || e.shiftKey || e.nativeEvent.isComposing) return;
    const t = e.target as HTMLElement;
    if (t.tagName !== "INPUT") return;
    const type = (t as HTMLInputElement).type;
    if (["checkbox", "radio", "button", "submit", "reset", "file"].includes(type)) return;
    if (t.getAttribute("aria-expanded") === "true") return;
    e.preventDefault();
    e.currentTarget.requestSubmit();
  }

  if (!active) return null;

  const body = (
    <>
      <div className="px-6 py-5 overflow-y-auto overscroll-contain min-h-0">{children}</div>
      {footer && <div className="flex justify-end gap-2 px-6 py-4 border-t border-border shrink-0">{footer}</div>}
    </>
  );

  return createPortal(
    <div
      ref={overlayRef}
      data-no-row-click
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4 overscroll-contain text-left"
      onMouseDown={(e) => e.target === overlayRef.current && void requestClose("backdrop")}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy || undefined}
        tabIndex={-1}
        className={cn(
          "bg-panel rounded-2xl shadow-pop border border-border w-full animate-fadeIn flex flex-col max-h-[90dvh] outline-none",
          sizes[size]
        )}
      >
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-border shrink-0">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-ink truncate">
              {title}
            </h2>
            {subtitle && <p className="text-[13px] text-ink-soft mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={() => void requestClose("x")}
            disabled={busy}
            aria-label="Yopish"
            className="w-9 h-9 -mr-1.5 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X size={20} />
          </button>
        </div>
        {onSubmit ? (
          <form onSubmit={handleSubmit} onKeyDown={handleFormKey} className="flex flex-col min-h-0">
            {body}
          </form>
        ) : (
          body
        )}
      </div>
      {Dialog}
    </div>,
    document.body
  );
}
