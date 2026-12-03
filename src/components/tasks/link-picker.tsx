"use client";

import { useEffect, useRef, useState } from "react";
import { Search, ShoppingCart, User, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { inputClass, postJson } from "@/components/finance/ui";
import type { LinkOption } from "@/lib/tasks";

export interface TaskLinks {
  order: { id: string; orderNumber: string } | null;
  counterparty: { id: string; name: string } | null;
}

/**
 * Vazifani buyurtma yoki kontragentga bog'lash: yozilgan matn bo'yicha
 * qidiradi. Har biri bittadan; tanlangani chip bo'lib turadi.
 */
export default function LinkPicker({
  value,
  onChange,
  disabled,
}: {
  value: TaskLinks;
  onChange: (v: TaskLinks) => void;
  disabled?: boolean;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<LinkOption[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (!term) return;
    let cancelled = false;
    const t = setTimeout(() => {
      postJson<{ items: LinkOption[] }>(`/api/vazifalar/links?q=${encodeURIComponent(term)}`, undefined, "GET")
        .then((r) => {
          if (!cancelled) setItems(r.items);
        })
        .catch(() => {});
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const pick = (o: LinkOption) => {
    if (o.kind === "order") onChange({ ...value, order: { id: o.id, orderNumber: o.label } });
    else onChange({ ...value, counterparty: { id: o.id, name: o.label } });
    setQ("");
    setItems([]);
    setOpen(false);
  };

  const shown = q.trim() ? items : [];

  return (
    <div ref={ref} className="space-y-2">
      {(value.order || value.counterparty) && (
        <div className="flex flex-wrap gap-1.5">
          {value.order && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border border-border bg-panel">
              <ShoppingCart size={13} className="text-primary" /> {value.order.orderNumber}
              {!disabled && (
                <button type="button" aria-label="Olib tashlash" onClick={() => onChange({ ...value, order: null })} className="text-ink-soft hover:text-danger">
                  <X size={13} />
                </button>
              )}
            </span>
          )}
          {value.counterparty && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border border-border bg-panel">
              <User size={13} className="text-primary" /> {value.counterparty.name}
              {!disabled && (
                <button type="button" aria-label="Olib tashlash" onClick={() => onChange({ ...value, counterparty: null })} className="text-ink-soft hover:text-danger">
                  <X size={13} />
                </button>
              )}
            </span>
          )}
        </div>
      )}
      {!disabled && (
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder="Buyurtma raqami, mijoz yoki ta'minotchi..."
            className={cn(inputClass, "pl-8")}
          />
          {open && shown.length > 0 && (
            <div className="absolute z-30 mt-1 w-full max-h-64 overflow-y-auto rounded-xl border border-border bg-panel shadow-xl py-1">
              {shown.map((o) => (
                <button
                  key={`${o.kind}-${o.id}`}
                  type="button"
                  onClick={() => pick(o)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-white/5"
                >
                  {o.kind === "order" ? <ShoppingCart size={14} className="text-primary shrink-0" /> : <User size={14} className="text-primary shrink-0" />}
                  <span className="font-medium truncate">{o.label}</span>
                  <span className="ml-auto text-xs text-ink-soft truncate">{o.hint}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
