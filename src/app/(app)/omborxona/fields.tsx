"use client";

// Ombor oynalari uchun umumiy maydonlar: o'nli son (vergul ham bo'ladi),
// oyna pastki qatori (xato tugma yonida), sabab tugmalari.

import type { Ref } from "react";
import { cn } from "@/lib/utils";
import { WRITE_OFF_REASONS } from "./helpers";

export const INPUT = "w-full px-3 py-2 rounded-xl border border-border bg-panel text-[13px]";
export const LABEL = "block text-xs text-ink-soft mb-1";

/** "1,5" va "1.5" ikkalasi ham ishlaydi; harf va ortiqcha belgilar tushib qoladi */
function clean(v: string): string {
  const x = v.replace(",", ".").replace(/[^\d.]/g, "");
  const [int, ...rest] = x.split(".");
  return rest.length === 0 ? int : `${int}.${rest.join("")}`;
}

export function DecimalInput({
  value,
  onChange,
  className,
  placeholder,
  id,
  autoFocus,
  inputRef,
  ariaLabel,
  ariaInvalid,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  id?: string;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  ariaLabel?: string;
  ariaInvalid?: boolean;
}) {
  return (
    <input
      ref={inputRef}
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      onChange={(e) => onChange(clean(e.target.value))}
      onFocus={(e) => e.currentTarget.select()}
      placeholder={placeholder}
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      aria-invalid={ariaInvalid || undefined}
      className={cn(INPUT, "tabular-nums", ariaInvalid && "border-danger", className)}
    />
  );
}

/**
 * Oyna pastki qatori: xato xabari tugmalar tepasida (aylanadigan qismdan
 * tashqarida), shuning uchun klaviatura ochiq telefonda ham ko'rinadi.
 */
export function FormFooter({ error, children }: { error?: string | null; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 w-full min-w-0">
      {error && (
        <p role="alert" className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-danger text-sm text-left">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  );
}

/** Tez tanlanadigan sabablar */
export function ReasonChips({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {WRITE_OFF_REASONS.map((r) => {
        const on = value.trim() === r;
        return (
          <button
            key={r}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? "" : r)}
            className={cn(
              "px-3 min-h-8 rounded-full border text-xs font-semibold transition-colors",
              on ? "border-primary bg-primary/10 text-primary" : "border-border text-ink-soft hover:bg-panel-2"
            )}
          >
            {r}
          </button>
        );
      })}
    </div>
  );
}
