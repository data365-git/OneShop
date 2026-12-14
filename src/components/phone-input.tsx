"use client";

import type { ClipboardEvent, InputHTMLAttributes } from "react";

// Telefon raqami maydoni:
//  • bo'sh bo'lsa faqat namuna (placeholder "+998 90 ...") ko'rinadi -
//    "+998" qiymat bo'lib yozilmaydi (ma'lumotdek ko'rinmasin). "+" siz
//    yozilgan raqamga O'zbekiston kodi o'zi qo'shiladi (90... -> +998 90...);
//  • faqat raqam qabul qiladi (harf va belgilar tashlab yuboriladi);
//  • "+998 90 123 45 67" ko'rinishida guruhlab turadi;
//  • faqat "+998" qolsa (hech narsa kiritilmagan) tashqariga "" qaytaradi,
//    shunda "bo'sh telefon" bazaga "+998" bo'lib tushib qolmaydi;
//  • to'liq raqam qo'yilsa (998901234567, +998 (90) 123-45-67,
//    90 123 45 67) - eski qiymat o'rniga to'g'ri raqam yoziladi.

const UZ = "+998";

export function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 15);
  if (!digits) return "";
  if (digits.startsWith("998")) {
    const r = digits.slice(3);
    const parts = [r.slice(0, 2), r.slice(2, 5), r.slice(5, 7), r.slice(7, 9)].filter(Boolean);
    return [UZ, ...parts].join(" ");
  }
  // Boshqa davlat raqami — guruhlamasdan, "+" va raqamlar
  return "+" + digits;
}

interface Props
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  value: string;
  onChange: (value: string) => void;
}

export default function PhoneInput({ value, onChange, placeholder, ...rest }: Props) {
  const emit = (raw: string) => {
    const s = raw.trim();
    const digits = s.replace(/\D/g, "");
    // "+" bilan boshlansa - xalqaro raqam, o'zgarishsiz; aks holda mahalliy raqamga +998
    const local = !s.startsWith("+") && digits !== "" && !digits.startsWith("998");
    const f = formatPhone(local ? `998${digits}` : s);
    onChange(f === UZ ? "" : f);
  };

  // To'liq raqam qo'yilsa - butun maydon almashadi (oldidagi "+998" ga qo'shilib ketmasin)
  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const digits = e.clipboardData.getData("text").replace(/\D/g, "");
    const el = e.currentTarget;
    const whole = el.selectionStart === 0 && el.selectionEnd === el.value.length;
    const onlyPrefix = el.value.replace(/\D/g, "") === "998" || el.value === "";
    if (digits.length === 9) {
      e.preventDefault();
      emit(UZ + digits);
    } else if (digits.length === 12 && digits.startsWith("998") && (whole || onlyPrefix || value === "")) {
      e.preventDefault();
      emit(digits);
    } else if (digits.length >= 10 && (whole || onlyPrefix)) {
      // Boshqa davlat raqami: +7..., +1...
      e.preventDefault();
      emit(digits);
    }
  }

  return (
    <input
      {...rest}
      type="tel"
      inputMode="tel"
      autoComplete={rest.autoComplete ?? "tel"}
      value={value}
      onChange={(e) => emit(e.target.value)}
      onPaste={onPaste}
      placeholder={placeholder ?? "+998 90 123 45 67"}
    />
  );
}
