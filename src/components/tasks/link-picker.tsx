"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Search, ShoppingCart, User, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { inputClass, postJson } from "@/components/finance/ui";
import { useAnchoredMenu } from "@/components/use-anchored-menu";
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
  // Qaysi so'rov bo'yicha natija kelgan - "topilmadi" ni to'g'ri ko'rsatish uchun
  const [doneFor, setDoneFor] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (!term) return;
    let cancelled = false;
    const t = setTimeout(() => {
      postJson<{ items: LinkOption[] }>(`/api/vazifalar/links?q=${encodeURIComponent(term)}`, undefined, "GET")
        .then((r) => {
          if (cancelled) return;
          setItems(r.items);
          setDoneFor(term);
          setActive(0);
        })
        .catch(() => {
          if (!cancelled) setDoneFor(term);
        });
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

  const term = q.trim();
  const shown = term ? items : [];
  const loading = !!term && doneFor !== term;
  const menuOpen = open && !!term;

  // Ro'yxat modal ichida pastga tushib, ko'rinmay qolmasin: maydon yoniga
  // fixed qilib qo'yiladi, pastda joy bo'lmasa tepaga ochiladi.
  useAnchoredMenu(menuOpen, inputRef, menuRef, [shown.length, loading]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!menuOpen) return;
    if (e.key === "ArrowDown" && shown.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % shown.length);
    } else if (e.key === "ArrowUp" && shown.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + shown.length) % shown.length);
    } else if (e.key === "Enter") {
      // Forma yuborilib ketmasin
      e.preventDefault();
      if (shown[active]) pick(shown[active]);
    } else if (e.key === "Escape") {
      // Ota oyna ham yopilib ketmasin
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
    }
  };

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
            ref={inputRef}
            value={q}
            onKeyDown={onKeyDown}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder="Buyurtma raqami, mijoz yoki ta'minotchi..."
            className={cn(inputClass, "pl-8")}
          />
          {menuOpen && (
            <div
              ref={menuRef}
              role="listbox"
              style={{ position: "fixed", visibility: "hidden" }}
              className="z-[70] max-w-[min(560px,calc(100vw-16px))] overflow-y-auto rounded-2xl border border-border bg-panel p-1.5 shadow-[0_18px_40px_-12px_rgb(var(--c-shadow)/0.28)] dark:shadow-[0_18px_40px_-12px_rgb(0_0_0/0.75)] animate-[selectIn_0.14s_ease-out]"
            >
              {shown.length === 0 ? (
                <p className="px-3 py-2 text-sm text-ink-soft">{loading ? "Qidirilmoqda..." : `"${term}" bo'yicha hech narsa topilmadi`}</p>
              ) : (
                shown.map((o, i) => (
                  <button
                    key={`${o.kind}-${o.id}`}
                    type="button"
                    role="option"
                    aria-selected={i === active}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(o)}
                    className={cn(
                      "w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-sm transition-colors",
                      i === active && "bg-gray-100"
                    )}
                  >
                    {o.kind === "order" ? <ShoppingCart size={14} className="text-primary shrink-0" /> : <User size={14} className="text-primary shrink-0" />}
                    <span className="font-medium truncate">{o.label}</span>
                    <span className="ml-auto pl-3 text-xs text-ink-soft truncate">{o.hint}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
