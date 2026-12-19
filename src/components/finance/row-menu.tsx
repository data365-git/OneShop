"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAnchoredMenu } from "@/components/use-anchored-menu";

export interface RowMenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  hidden?: boolean;
}

// Jadval qatoridagi kam ishlatiladigan amallar - «⋯» ichida. Menyu `fixed`
// joylashadi, shuning uchun jadvalning overflow konteyneri uni kesmaydi.
export default function RowMenu({ items, label }: { items: RowMenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useAnchoredMenu(open, btn, menu);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const items = () => Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const list = items();
        if (list.length === 0) return;
        e.preventDefault();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === "ArrowDown" ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
        list[i < 0 && e.key === "ArrowUp" ? list.length - 1 : next].focus();
      }
    };
    // Menyu ochilganda birinchi bandga o'tadi
    requestAnimationFrame(() => items()[0]?.focus());
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const visible = items.filter((i) => !i.hidden);
  if (visible.length === 0) return null;

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Amallar: ${label}`}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Boshqa amallar"
        className={cn("w-8 h-8 grid place-items-center rounded-lg text-ink-soft hover:bg-panel-2 hover:text-ink", open && "bg-panel-2 text-ink")}
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          style={{ visibility: "hidden" }}
          className="fixed z-50 w-56 overflow-y-auto rounded-xl border border-border bg-panel shadow-pop p-1 animate-fadeIn"
        >
          {visible.map((i) => (
            <button
              key={i.label}
              type="button"
              role="menuitem"
              disabled={i.disabled}
              onClick={() => {
                setOpen(false);
                btn.current?.focus();
                i.onClick();
              }}
              className={cn(
                "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-semibold text-left disabled:opacity-40",
                i.danger ? "text-danger hover:bg-rose-50" : "text-ink hover:bg-panel-2"
              )}
            >
              {i.icon && <span className={i.danger ? "" : "text-ink-soft"}>{i.icon}</span>}
              {i.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
