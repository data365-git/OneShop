import type { ReactNode } from "react";
import HelpTip from "@/components/help-tip";

/** Majburiy maydon belgisi: qizil yulduzcha. Ixtiyoriy maydonda hech narsa chiqmaydi. */
export function RequiredMark() {
  return (
    <span className="req-mark text-danger ml-0.5 font-bold" aria-hidden="true" title="Majburiy maydon">
      *
    </span>
  );
}

/**
 * Yalang yorliq (forma maydoni ichida emas, masalan jadval ustuni yoki maxsus qator uchun):
 * `<Label required>Nomi</Label>`. Majburiy bo'lsa qizil *, ixtiyoriyda belgi yo'q.
 */
export function Label({
  children,
  required,
  htmlFor,
  className,
}: {
  children: ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <label htmlFor={htmlFor} className={className ?? "block text-xs font-semibold text-ink-soft mb-1"}>
      {children}
      {required && <RequiredMark />}
      {required && <span className="sr-only"> (majburiy)</span>}
    </label>
  );
}

interface FieldProps {
  label: ReactNode;
  /** Majburiy maydon: label yonida qizil *. Ixtiyoriy maydonga bermang. */
  required?: boolean;
  hint?: ReactNode;
  /** Maydon ostidagi xato (qaysi maydon va nima uchun) */
  error?: string | null;
  htmlFor?: string;
  /** "!" izoh belgisi: murakkab tushuncha (tannarx, kurs...) uchun 1-2 gap */
  tip?: ReactNode;
  className?: string;
  children: ReactNode;
}

/**
 * Hamma formalar uchun yagona maydon: yorliq + (majburiy bo'lsa) qizil yulduzcha
 * + izoh + xato. Sahifa o'z `<label>` va "*" yozmaydi (ERP.md 6.3).
 */
export default function Field({ label, required, hint, error, htmlFor, tip, className, children }: FieldProps) {
  return (
    <div className={className}>
      <div className="flex items-center gap-1 mb-1">
        <label htmlFor={htmlFor} className="block text-xs font-semibold text-ink-soft">
          {label}
          {required && <RequiredMark />}
          {required && <span className="sr-only"> (majburiy)</span>}
        </label>
        {tip && <HelpTip>{tip}</HelpTip>}
      </div>
      {children}
      {hint && !error && <p className="text-xs text-ink-soft mt-1">{hint}</p>}
      {error && (
        <p className="text-xs text-danger mt-1" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export { Field };
