"use client";

import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

// Katta summa kiritiladigan joylarda (ko'chirish, tranzaksiya, avans...)
// necha pul ekanini tez ilg'ab olish qiyin bo'lganidan — 1 000 000 va
// 10 000 000 bir-biridan ajralib turishi uchun raqamlar yozilayotganda
// ham ming ajratuvchi bo'shliq bilan ko'rsatiladi. Qiymatning o'zi (raw)
// xom raqamli string sifatida saqlanadi — formatlash faqat ko'rinishda.
function groupDigits(digits: string): string {
  if (!digits) return "";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

interface MoneyInputProps {
  value: string;
  onChange: (raw: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  /** Kasr qismiga ruxsat (dollar, yevro): ko'pi bilan 2 xona */
  decimals?: boolean;
  /**
   * Valyuta: UZS dan boshqasida (USD, EUR...) kasr doim yoqiladi.
   * UZS da `decimals` prop'i hal qiladi (avvalgidek).
   */
  currency?: string;
  /** Manfiy qiymat («-» bilan): balansni to'g'rilash, boshlang'ich qoldiq */
  allowNegative?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
  name?: string;
  /** Xato maydon: qizil chegara va aria-invalid */
  invalid?: boolean;
}

/** Boshidagi ortiqcha nollar olib tashlanadi: "0012" -> "12", "00.5" -> "0.5" */
function trimLeadingZeros(int: string): string {
  return int.replace(/^0+(?=\d)/, "");
}

export function sanitize(input: string, decimals: boolean, allowNegative: boolean): string {
  const neg = allowNegative && /^\s*[-−]/.test(input);
  let body: string;
  if (!decimals) body = trimLeadingZeros(input.replace(/[^\d]/g, ""));
  else {
    const cleaned = input.replace(",", ".").replace(/[^\d.]/g, "");
    const [int, ...rest] = cleaned.split(".");
    const head = trimLeadingZeros(int);
    body = rest.length === 0 ? head : `${head}.${rest.join("").slice(0, 2)}`;
  }
  return neg ? `-${body}` : body;
}

function display(raw: string): string {
  const neg = raw.startsWith("-");
  const body = neg ? raw.slice(1) : raw;
  const [int, frac] = body.split(".");
  const shown = frac === undefined ? groupDigits(int) : `${groupDigits(int)}.${frac}`;
  return neg ? `-${shown}` : shown;
}

// Kursor o'rni: formatlashdan keyin ham shu belgidan keyin turadi
// (bo'shliqlar hisobga olinmaydi - faqat raqam, nuqta, minus)
const SIGNIFICANT = /[\d.,\-−]/;
function countSignificant(text: string): number {
  let n = 0;
  for (const ch of text) if (SIGNIFICANT.test(ch)) n++;
  return n;
}
function caretFor(shown: string, significant: number): number {
  if (significant <= 0) return 0;
  let n = 0;
  for (let i = 0; i < shown.length; i++) {
    if (SIGNIFICANT.test(shown[i])) n++;
    if (n === significant) return i + 1;
  }
  return shown.length;
}

export default function MoneyInput({
  value,
  onChange,
  placeholder,
  className,
  autoFocus,
  decimals = false,
  currency,
  allowNegative = false,
  disabled,
  ariaLabel,
  id,
  name,
  invalid,
}: MoneyInputProps) {
  const withDecimals = currency && currency !== "UZS" ? true : decimals;
  const inputRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);
  const pointerRef = useRef(false);
  const shown = display(value);

  useLayoutEffect(() => {
    const el = inputRef.current;
    const sig = caretRef.current;
    if (!el || sig === null || document.activeElement !== el) return;
    caretRef.current = null;
    const pos = caretFor(el.value, sig);
    el.setSelectionRange(pos, pos);
  }, [shown]);

  return (
    <input
      ref={inputRef}
      id={id}
      name={name}
      type="text"
      inputMode={withDecimals ? "decimal" : "numeric"}
      autoComplete="off"
      value={shown}
      onChange={(e) => {
        const el = e.target;
        caretRef.current = countSignificant(el.value.slice(0, el.selectionStart ?? el.value.length));
        onChange(sanitize(el.value, withDecimals, allowNegative));
      }}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      // Sichqoncha bilan bosilganda kursor bosilgan joyda qoladi; Tab bilan
      // kelinganda butun summa belgilanadi (ustidan yozish oson)
      onPointerDown={() => {
        pointerRef.current = true;
      }}
      onFocus={(e) => {
        if (!pointerRef.current) e.currentTarget.select();
        pointerRef.current = false;
      }}
      onBlur={() => {
        pointerRef.current = false;
      }}
      placeholder={placeholder}
      className={cn("tabular-nums", className, invalid && "border-danger focus:border-danger")}
      autoFocus={autoFocus}
    />
  );
}
