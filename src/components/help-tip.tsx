"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * "!" izoh belgisi: murakkab tushuncha (Prognoz, Byudjet, tannarx, kurs...) yonida.
 * Ustiga borilsa yoki bosilsa 1-2 gaplik izoh chiqadi (telefonda bosib ochiladi).
 * Matnlar `src/lib/help-tips.ts` da turadi: `<HelpTip tip="tannarx" />`.
 */
export default function HelpTip({
  children,
  label = "Izoh",
  className,
  side = "bottom",
}: {
  /** 1-2 gap: nima ekani va qanday hisoblanishi */
  children: ReactNode;
  label?: string;
  className?: string;
  side?: "bottom" | "top";
}) {
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const open = pinned || hover;

  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPinned(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  return (
    <span
      ref={root}
      className={cn("relative inline-flex align-middle", className)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      data-help-tip
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinned((p) => !p);
        }}
        className="grid place-items-center w-5 h-5 rounded-full text-ink-soft hover:text-primary hover:bg-accent-soft transition-colors"
      >
        <Info size={15} strokeWidth={2.2} />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={cn(
            "help-tip-pop absolute z-50 left-1/2 -translate-x-1/2 w-64 max-w-[80vw] rounded-xl border border-border bg-panel p-3 text-xs font-medium leading-relaxed text-ink shadow-pop normal-case tracking-normal text-left whitespace-normal",
            side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5"
          )}
        >
          {children}
        </span>
      )}
    </span>
  );
}
