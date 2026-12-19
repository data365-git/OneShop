"use client";

import { useEffect, useRef, useState } from "react";
import { formatMoney, formatNumber } from "@/lib/utils";

// Ko'rsatkich raqami 0 dan (yoki oldingi qiymatdan) yangi qiymatgacha
// "sanab" chiqadi. Server va birinchi client render'da aynan yakuniy
// qiymat chiqadi (hydration mos keladi), animatsiya faqat effektda —
// React'ning o'z state'i orqali, DOM'ga qo'lda tegilmaydi.

type Kind = "money" | "number" | "percent" | "compact";

interface Props {
  value: number;
  kind?: Kind;
  currency?: string;
  /** percent uchun kasr xonalari (default 1) */
  decimals?: number;
  className?: string;
  /** Katta so'm summasi (1 mln dan) qisqa ko'rinadi: "100,1 mln so'm"; to'liq summa sichqoncha ustida (title) */
  rounded?: boolean;
}

// Qisqa: raqam kun davomida ko'p marta ko'riladi, foydalanuvchi uni darhol o'qiy olishi kerak
const DURATION = 350;

// 40 000 000 → "40 mln", 1 500 000 000 → "1,5 mlrd"
export function compactNumber(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e12) return `${+(n / 1e12).toFixed(1)} trln`.replace(".", ",");
  if (a >= 1e9) return `${+(n / 1e9).toFixed(1)} mlrd`.replace(".", ",");
  if (a >= 1e6) return `${+(n / 1e6).toFixed(1)} mln`.replace(".", ",");
  if (a >= 1e3) return `${Math.round(n / 1e3)} ming`;
  return String(Math.round(n));
}

function format(v: number, kind: Kind, currency: string, decimals: number): string {
  switch (kind) {
    case "money":
      // UZS — butun so'm; boshqa valyutalar formatMoney ichida 2 xonali
      return formatMoney(currency === "UZS" ? Math.round(v) : v, currency);
    case "percent":
      return `${v.toFixed(decimals).replace(".", ",")}%`;
    case "compact":
      return compactNumber(v);
    default:
      return formatNumber(Math.round(v));
  }
}

export default function AnimatedNumber({
  value,
  kind = "number",
  currency = "UZS",
  decimals = 1,
  className,
  rounded = false,
}: Props) {
  const [display, setDisplay] = useState(value);
  // Birinchi ko'rinishda yakuniy qiymat darhol chiqadi (0 dan sanalmaydi):
  // sahifa ochilganda pul summasi bir soniya noto'g'ri ko'rinib turmasin.
  // Animatsiya faqat qiymat keyin o'zgarganda (masalan saqlashdan so'ng) ishlaydi.
  const fromRef = useRef(value);

  useEffect(() => {
    const from = fromRef.current;
    fromRef.current = value;
    if (from === value || !Number.isFinite(value)) {
      const id = requestAnimationFrame(() => setDisplay(value));
      return () => cancelAnimationFrame(id);
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = requestAnimationFrame(() => setDisplay(value));
      return () => cancelAnimationFrame(id);
    }
    // Boshlanish vaqtini birinchi kadrning o'zidan olamiz: rAF'ga berilgan
    // `now` kadr boshlangan payt bo'lib, effekt ichidagi performance.now()
    // dan oldin bo'lishi mumkin — aks holda progress manfiy chiqib, bir
    // kadrga "-0,4%" kabi manfiy son ko'rinib qolardi.
    let start = -1;
    let finished = false;
    let id = requestAnimationFrame(function step(now) {
      if (start < 0) start = now;
      const p = Math.min(1, Math.max(0, (now - start) / DURATION));
      const eased = 1 - Math.pow(1 - p, 3);
      // Oxirgi kadrda aynan haqiqiy qiymat — yaxlitlash xatosi qolmasin
      setDisplay(p >= 1 ? value : from + (value - from) * eased);
      if (p < 1) id = requestAnimationFrame(step);
      else finished = true;
    });
    return () => {
      cancelAnimationFrame(id);
      // Faqat yarmida uzilgan animatsiya (masalan StrictMode qayta mount)
      // keyingi safar boshidan boshlanadi; tugagani esa A → B davom etadi
      if (!finished) fromRef.current = from;
    };
  }, [value]);

  // Faqat kartalar uchun (jadvalda doim to'liq summa)
  const short = rounded && kind === "money" && currency === "UZS" && Math.abs(display) >= 1e6 ? `${compactNumber(display)} so'm` : "";
  return (
    <span className={className} style={{ fontVariantNumeric: "tabular-nums" }} title={short ? formatMoney(Math.round(display), currency) : undefined}>
      {short ? short : format(display, kind, currency, decimals)}
    </span>
  );
}
