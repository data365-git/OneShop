"use client";

import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";

/**
 * Forma maydoni: yorliq boshqaruvga bog'lanadi (yorliqni bossa - maydon
 * fokuslanadi, ekran o'quvchi nomini o'qiydi). Bitta element (input, Select,
 * MoneyInput, DatePicker, PhoneInput) berilsa unga `id` qo'yiladi; bir
 * nechta element bo'lsa - guruh sifatida yorliqlanadi.
 */
export function FormField({
  label,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  hint?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const uid = useId();
  const labelId = `${uid}-l`;
  const single = isValidElement(children) && typeof children.type !== "string" ? true : isValidElement(children) && ["input", "textarea", "select"].includes(children.type as string);
  const controlId = single && isValidElement(children) ? ((children.props as { id?: string }).id ?? `${uid}-c`) : undefined;
  const control =
    single && isValidElement(children) && !(children.props as { id?: string }).id
      ? cloneElement(children as ReactElement<{ id?: string }>, { id: controlId })
      : children;
  return (
    <div className={className} role={single ? undefined : "group"} aria-labelledby={single ? undefined : labelId}>
      <label id={labelId} htmlFor={controlId} className="block text-[11px] font-bold text-ink-soft mb-1">
        {label}
        {required && (
          <span className="text-danger ml-0.5" aria-hidden>
            *
          </span>
        )}
      </label>
      {control}
      {hint && <p className="text-[11px] text-ink-soft mt-1">{hint}</p>}
    </div>
  );
}
