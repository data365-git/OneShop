"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

// Qisqa xabarlar (toast): saqlandi / xato / ma'lumot. Har qanday client
// fayldan hook'siz chaqiriladi:
//
//   import { toast } from "@/components/toast";
//   toast.success("Saqlandi");
//   toast.error("Saqlab bo'lmadi: ...");
//   toast.info("Nusxa olindi");
//   toast.success("O'chirildi", { action: { label: "Qaytarish", onClick: undo } });
//
// <ToastProvider /> app/(app)/layout.tsx da bir marta turadi. Desktop'da
// o'ng pastda, telefonda pastda o'rtada; 4 s (xato - 6 s) dan keyin o'zi
// yopiladi, ustiga sichqoncha olib borilsa kutib turadi; ko'pi bilan 3 ta.

export type ToastKind = "success" | "error" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  /** Toastdagi tugma (masalan "Qaytarish"). Bosilsa toast yopiladi. */
  action?: ToastAction;
  /** Ko'rinish vaqti, ms (action bo'lsa standart 7 s). */
  duration?: number;
}

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
}

const MAX = 3;
const DURATION: Record<ToastKind, number> = { success: 4000, info: 4000, error: 6000 };

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const EMPTY: ToastItem[] = [];

function emit() {
  listeners.forEach((l) => l());
}

function clearTimer(id: number) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}

function schedule(id: number, ms: number) {
  clearTimer(id);
  timers.set(id, setTimeout(() => dismiss(id), ms));
}

function dismiss(id: number) {
  clearTimer(id);
  const next = items.filter((t) => t.id !== id);
  if (next.length === items.length) return;
  items = next;
  emit();
}

function push(kind: ToastKind, message: string, opts?: ToastOptions): number {
  if (typeof window === "undefined" || !message) return 0;
  const ms = opts?.duration ?? (opts?.action ? 7000 : DURATION[kind]);
  // Bir xil xabar ketma-ket bosilsa - yangisi eskisining o'rnini oladi
  // (action'li toastlar birlashtirilmaydi: har birining o'z "Qaytarish"i bor)
  const same = opts?.action ? undefined : items.find((t) => t.kind === kind && t.message === message && !t.action);
  if (same) {
    schedule(same.id, ms);
    return same.id;
  }
  const id = ++seq;
  const next = [...items, { id, kind, message, action: opts?.action }];
  while (next.length > MAX) {
    const old = next.shift();
    if (old) clearTimer(old.id);
  }
  items = next;
  schedule(id, ms);
  emit();
  return id;
}

export const toast = {
  success: (message: string, opts?: ToastOptions) => push("success", message, opts),
  error: (message: string, opts?: ToastOptions) => push("error", message, opts),
  info: (message: string, opts?: ToastOptions) => push("info", message, opts),
  dismiss,
};

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

const ICON: Record<ToastKind, ReactNode> = {
  success: <CheckCircle2 size={18} className="text-success shrink-0" aria-hidden />,
  error: <AlertCircle size={18} className="text-danger shrink-0" aria-hidden />,
  info: <Info size={18} className="text-primary shrink-0" aria-hidden />,
};

const EDGE: Record<ToastKind, string> = {
  success: "bg-success",
  error: "bg-danger",
  info: "bg-primary",
};

export function ToastProvider({ children }: { children?: ReactNode }) {
  const list = useSyncExternalStore(subscribe, () => items, () => EMPTY);
  return (
    <>
      {children}
      <div
        role="status"
        aria-live="polite"
        data-trap-ignore
        data-print-hide
        className="toast-region fixed z-[80] bottom-4 inset-x-4 flex flex-col items-center gap-2 pointer-events-none sm:inset-x-auto sm:right-4 sm:items-end print:hidden"
      >
        {list.map((t) => (
          <div
            key={t.id}
            onMouseEnter={() => clearTimer(t.id)}
            onMouseLeave={() => schedule(t.id, 2500)}
            className={cn(
              "relative overflow-hidden pointer-events-auto w-full max-w-[380px] flex items-start gap-2.5 rounded-xl border border-border bg-panel shadow-pop pl-3.5 pr-1.5 py-2.5 text-[13px] text-ink animate-fadeIn"
            )}
          >
            <span className={cn("absolute inset-y-0 left-0 w-[3px]", EDGE[t.kind])} aria-hidden />
            <span className="pt-[5px]">{ICON[t.kind]}</span>
            <p className="flex-1 min-w-0 py-1.5 leading-snug break-words">
              {t.kind === "error" && <span className="sr-only">Xato: </span>}
              {t.message}
            </p>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  const a = t.action;
                  dismiss(t.id);
                  a?.onClick();
                }}
                className="h-8 shrink-0 self-center px-2.5 rounded-lg text-[13px] font-semibold text-primary hover:bg-panel-2"
              >
                {t.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Yopish"
              className="w-8 h-8 shrink-0 grid place-items-center rounded-lg text-ink-soft hover:text-ink hover:bg-panel-2"
            >
              <X size={15} aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

export default ToastProvider;
