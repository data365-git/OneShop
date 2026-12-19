"use client";

import { Children, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CheckCircle2, Clock, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { paymentDirLabel, paymentStatusLabel } from "@/lib/labels";
import type { FinanceCategoryOption } from "@/lib/finance-options";

export const inputClass =
  "w-full px-3 py-2.5 rounded-xl border border-border bg-panel text-[13px] font-medium outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 disabled:opacity-50";

// Yorliq maydon bilan bog'lanadi (htmlFor + id): yorliqni bosish maydonga
// o'tkazadi, ekran o'quvchi maydon nomini o'qiydi. Bitta element bo'lsa id
// o'zi beriladi (Select, MoneyInput, DatePicker, input, textarea).
export function Field({
  label,
  children,
  hint,
  className,
  required,
  error,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  className?: string;
  required?: boolean;
  /** Maydon ostidagi xato matni (qizil) */
  error?: string;
}) {
  const autoId = useId();
  const only = Children.count(children) === 1 ? Children.toArray(children)[0] : null;
  let fieldId: string | undefined;
  let content = children;
  if (isValidElement(only) && typeof only.type !== "symbol" && !["div", "fieldset", "p", "span"].includes(only.type as string)) {
    const props = (only as ReactElement<{ id?: string }>).props;
    fieldId = props.id ?? autoId;
    if (!props.id) content = cloneElement(only as ReactElement<{ id?: string }>, { id: fieldId });
  }
  return (
    <div className={className}>
      <label htmlFor={fieldId} className="block text-[11px] font-bold text-ink-soft mb-1">
        {label}
        {required && (
          <span className="text-danger" aria-hidden>
            {" "}
            *
          </span>
        )}
      </label>
      {content}
      {error ? (
        <p className="text-[11px] font-semibold text-danger mt-1">{error}</p>
      ) : (
        hint && <p className="text-[11px] text-ink-soft mt-1">{hint}</p>
      )}
    </div>
  );
}

export { COLOR_NAMES, COLOR_DOT, COLOR_LABEL } from "./colors";
import { COLOR_DOT } from "./colors";

export function ColorDot({ color, className }: { color: string | null | undefined; className?: string }) {
  return <span className={cn("inline-block w-2 h-2 rounded-full shrink-0", COLOR_DOT[color ?? ""] ?? "bg-gray-300", className)} />;
}

export function DirBadge({ dir }: { dir: "IN" | "OUT" | "TRANSFER" }) {
  const look = {
    IN: { icon: <ArrowDownLeft size={12} />, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    OUT: { icon: <ArrowUpRight size={12} />, cls: "bg-rose-50 text-rose-700 border-rose-200" },
    TRANSFER: { icon: <ArrowLeftRight size={12} />, cls: "bg-blue-50 text-blue-700 border-blue-200" },
  }[dir];
  return (
    <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap", look.cls)}>
      {look.icon}
      {paymentDirLabel[dir]}
    </span>
  );
}

export function StatusBadge({ status }: { status: "CONFIRMED" | "PENDING" | "CANCELLED" }) {
  const look = {
    CONFIRMED: { icon: <CheckCircle2 size={12} />, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    PENDING: { icon: <Clock size={12} />, cls: "bg-amber-50 text-amber-700 border-amber-200" },
    CANCELLED: { icon: <XCircle size={12} />, cls: "bg-rose-50 text-rose-700 border-rose-200" },
  }[status];
  return (
    <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap", look.cls)}>
      {look.icon}
      {paymentStatusLabel[status]}
    </span>
  );
}

/** Kategoriya tanlovi: "Ijara", "Ijara / Ombor" ... (arxivdagi va tizimniki yashiriladi) */
export function categoryOptions(
  categories: FinanceCategoryOption[],
  type: "income" | "expense" | null,
  opts: { keepId?: string | null; keepSubId?: string | null; withSubs?: boolean } = {}
) {
  // Subkategoriyalarda `parent` bor - qidiruvli ro'yxat ularni asosiy
  // kategoriya ichiga yig'ib, yopiq ko'rsatadi
  const out: { value: string; label: string; group?: string; parent?: string; short?: string }[] = [];
  for (const c of categories) {
    if (type && c.type !== type) continue;
    const keep = c.id === opts.keepId;
    if ((c.archived || c.isSystem) && !keep) continue;
    out.push({ value: c.id, label: `${c.icon ? `${c.icon} ` : ""}${c.name}` });
    if (opts.withSubs) {
      for (const s of c.subcategories) {
        if (s.archived && s.id !== opts.keepSubId) continue;
        out.push({ value: `sub:${s.id}`, label: `${c.name} / ${s.name}`, parent: c.id, short: s.name });
      }
    }
  }
  return out;
}

/** "sub:<id>" yoki kategoriya id -> { categoryId, subcategoryId } */
export function splitCategoryValue(categories: FinanceCategoryOption[], v: string) {
  if (!v) return { categoryId: null, subcategoryId: null };
  if (v.startsWith("sub:")) {
    const subId = v.slice(4);
    const parent = categories.find((c) => c.subcategories.some((s) => s.id === subId));
    return { categoryId: parent?.id ?? null, subcategoryId: subId };
  }
  return { categoryId: v, subcategoryId: null };
}

export async function postJson<T = unknown>(url: string, body?: unknown, method = "POST"): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ ok: false, error: { message: "Server javobi noto'g'ri" } }));
  if (!data.ok) throw new Error(data.error?.message ?? "Xatolik yuz berdi");
  return data.data as T;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result);
      resolve(s.slice(s.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Faylni o'qib bo'lmadi"));
    reader.readAsDataURL(file);
  });
}

// ── Havolalar: ism bosilsa o'sha sahifaga o'tadi ────────────────

/** Kontragent turiga qarab sahifa: mijoz, xodim yoki kontragent */
export function counterpartyHref(id: string, type: string | null | undefined): string {
  if (type === "CLIENT") return `/mijozlar/${id}`;
  if (type === "EMPLOYEE") return `/xodimlar/${id}`;
  return `/kontragentlar/${id}`;
}

const linkClass = "hover:text-primary hover:underline underline-offset-2";

/**
 * Qatorni bosganda oyna ochiladigan jadvallarda ham ishlaydi: havolani
 * bosish qatorning o'ziga o'tmaydi (stopPropagation).
 */
export function EntityLink({
  href,
  children,
  className,
  title,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <Link href={href} title={title} className={cn(linkClass, className)} onClick={(e) => e.stopPropagation()}>
      {children}
    </Link>
  );
}

/** Kontragent nomi (bo'lsa havola, matnli yozuv bo'lsa oddiy matn) */
export function CounterpartyLink({
  id,
  type,
  name,
  className,
}: {
  id: string | null;
  type?: string | null;
  name: string | null;
  className?: string;
}) {
  if (!name) return <span className="text-ink-soft">-</span>;
  if (!id) return <span className={className}>{name}</span>;
  return (
    <EntityLink href={counterpartyHref(id, type)} className={className}>
      {name}
    </EntityLink>
  );
}
