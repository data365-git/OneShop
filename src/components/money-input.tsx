"use client";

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
  disabled?: boolean;
  ariaLabel?: string;
}

function sanitize(input: string, decimals: boolean): string {
  if (!decimals) return input.replace(/[^\d]/g, "");
  const cleaned = input.replace(",", ".").replace(/[^\d.]/g, "");
  const [int, ...rest] = cleaned.split(".");
  if (rest.length === 0) return int;
  return `${int}.${rest.join("").slice(0, 2)}`;
}

function display(raw: string): string {
  const [int, frac] = raw.split(".");
  return frac === undefined ? groupDigits(int) : `${groupDigits(int)}.${frac}`;
}

export default function MoneyInput({
  value,
  onChange,
  placeholder,
  className,
  autoFocus,
  decimals = false,
  disabled,
  ariaLabel,
}: MoneyInputProps) {
  return (
    <input
      type="text"
      inputMode={decimals ? "decimal" : "numeric"}
      value={display(value)}
      onChange={(e) => onChange(sanitize(e.target.value, decimals))}
      disabled={disabled}
      aria-label={ariaLabel}
      onFocus={(e) => e.currentTarget.select()}
      placeholder={placeholder}
      className={className}
      autoFocus={autoFocus}
    />
  );
}
