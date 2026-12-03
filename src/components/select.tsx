"use client";

import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { ChevronDown, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

// Native <select>'ning ochilgan ro'yxati brauzer/OS tomonidan chizilib,
// stil berib bo'lmaydi - shu uchun o'zimiznikini yasadik: yopiq holati
// tugma, ochilganda esa sayt uslubidagi ro'yxat chiqadi.
//
// Ro'yxat `position: fixed` bilan DOM ichida (portal emas) ochiladi:
// - modal yoki `overflow` konteyner ichida kesilib qolmaydi;
// - ota popover/oynalarning "tashqariga bosildi" tekshiruvi buzilmaydi;
// - pastda joy bo'lmasa tepaga ochiladi.

const DEFAULT_TRIGGER =
  "w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm hover:border-primary/40";

interface BaseProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  "aria-label"?: string;
  /** Mos variant bo'lmasa birinchisini ko'rsatish (native <select> kabi) */
  fallbackToFirst?: boolean;
}

function SelectBase({
  value,
  onValueChange,
  options,
  placeholder = "Tanlang...",
  className,
  disabled,
  error,
  id,
  "aria-label": ariaLabel,
  fallbackToFirst,
}: BaseProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typeahead = useRef({ text: "", at: 0 });
  const listId = useId();

  const selectedIndex = options.findIndex((o) => o.value === value);
  const shown = selectedIndex >= 0 ? options[selectedIndex] : fallbackToFirst ? options[0] : undefined;
  const isEmptyValue = !shown || shown.value === "";

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const t = trigger.getBoundingClientRect();
    menu.style.minWidth = `${t.width}px`;
    menu.style.maxHeight = "288px";
    menu.style.top = "0px";
    menu.style.left = "0px";
    // Ota elementda transform bo'lsa, fixed shunga nisbatan bo'ladi -
    // (0,0) qayerga tushganini o'lchab, farqini to'g'rilaymiz.
    const origin = menu.getBoundingClientRect();
    const mh = menu.offsetHeight;
    const mw = menu.offsetWidth;
    const below = window.innerHeight - t.bottom - 8;
    const above = t.top - 8;
    const up = below < Math.min(mh, 220) && above > below;
    const maxH = Math.max(120, Math.min(288, (up ? above : below) - 6));
    menu.style.maxHeight = `${maxH}px`;
    const h = Math.min(mh, maxH);
    const top = up ? t.top - 6 - h : t.bottom + 6;
    const left = Math.max(8, Math.min(t.left, window.innerWidth - 8 - mw));
    menu.style.top = `${top - origin.top}px`;
    menu.style.left = `${left - origin.left}px`;
    menu.style.visibility = "visible";
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place, options.length]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onMove() {
      place();
    }
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  // Faol variant ko'rinib tursin
  useEffect(() => {
    if (!open || active < 0) return;
    const el = menuRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function openMenu() {
    if (disabled) return;
    setActive(selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled));
    setOpen(true);
  }

  function choose(i: number) {
    const o = options[i];
    if (!o || o.disabled) return;
    if (o.value !== value) onValueChange(o.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function step(from: number, dir: 1 | -1) {
    for (let i = from + dir; i >= 0 && i < options.length; i += dir) {
      if (!options[i].disabled) return i;
    }
    return from;
  }

  function onKeyDown(e: ReactKeyboardEvent) {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((a) => step(a, 1));
        return;
      case "ArrowUp":
        e.preventDefault();
        setActive((a) => step(a, -1));
        return;
      case "Home":
        e.preventDefault();
        setActive(step(-1, 1));
        return;
      case "End":
        e.preventDefault();
        setActive(step(options.length, -1));
        return;
      case "Enter":
      case " ":
        e.preventDefault();
        choose(active);
        return;
      case "Escape":
        // Ota oyna/panel ham Esc bilan yopilib ketmasin
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        setOpen(false);
        return;
      case "Tab":
        setOpen(false);
        return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      const ta = typeahead.current;
      ta.text = now - ta.at > 700 ? e.key.toLowerCase() : ta.text + e.key.toLowerCase();
      ta.at = now;
      const hit = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(ta.text));
      if (hit >= 0) setActive(hit);
    }
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        className={cn(
          className ?? DEFAULT_TRIGGER,
          "flex items-center justify-between gap-2 text-left transition-colors outline-none",
          "focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15",
          "disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer",
          error && "!border-danger",
          open && "!border-primary ring-2 ring-primary/15"
        )}
      >
        <span className={cn("truncate", isEmptyValue && "text-ink-soft")}>{shown ? shown.label : placeholder}</span>
        <ChevronDown
          size={15}
          className={cn("shrink-0 text-ink-soft transition-transform duration-200", open && "rotate-180 text-primary")}
        />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          style={{ position: "fixed", visibility: "hidden" }}
          className="z-[70] max-w-[min(420px,calc(100vw-16px))] overflow-auto rounded-2xl border border-border bg-panel p-1.5 shadow-[0_18px_40px_-12px_rgb(var(--c-shadow)/0.28)] dark:shadow-[0_18px_40px_-12px_rgb(0_0_0/0.75)] animate-[selectIn_0.14s_ease-out]"
        >
          {options.length === 0 ? (
            <p className="px-3 py-2 text-sm text-ink-soft">Variantlar yo&apos;q</p>
          ) : (
            options.map((o, i) => {
              const isSel = i === selectedIndex;
              return (
                <div
                  key={`${o.value}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled || undefined}
                  onMouseEnter={() => !o.disabled && setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                  className={cn(
                    "flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-sm cursor-pointer select-none transition-colors",
                    o.disabled && "opacity-40 cursor-not-allowed",
                    isSel ? "text-primary font-semibold" : "text-ink",
                    i === active && !o.disabled && (isSel ? "bg-accent-soft" : "bg-gray-100"),
                    i !== active && isSel && "bg-accent-soft/60"
                  )}
                >
                  <span className={cn("truncate", o.value === "" && !isSel && "text-ink-soft")}>{o.label}</span>
                  {isSel && <Check size={15} className="shrink-0" />}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  "aria-label"?: string;
}

export default function Select({ onChange, ...rest }: Props) {
  return <SelectBase {...rest} onValueChange={onChange} />;
}

// ── <select> o'rnini bosuvchi ────────────────────────────────────────────
// Xuddi native <select> kabi yoziladi (ichida <option>lar, onChange(e) da
// e.target.value), shuning uchun mavjud kodni o'zgartirmasdan almashtirsa
// bo'ladi.

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function collectOptions(children: ReactNode, out: SelectOption[] = []): SelectOption[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ children?: ReactNode; value?: string | number; disabled?: boolean }>;
    if (el.type === Fragment || el.type === "optgroup") {
      collectOptions(el.props.children, out);
      return;
    }
    if (el.type === "option") {
      const label = textOf(el.props.children);
      out.push({
        value: el.props.value != null ? String(el.props.value) : label,
        label,
        disabled: el.props.disabled,
      });
    }
  });
  return out;
}

export interface NativeSelectProps {
  value: string | number;
  onChange?: (e: { target: { value: string } }) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
}

export function NativeSelect({ value, onChange, children, ...rest }: NativeSelectProps) {
  return (
    <SelectBase
      {...rest}
      value={String(value)}
      options={collectOptions(children)}
      fallbackToFirst
      onValueChange={(v) => onChange?.({ target: { value: v } })}
    />
  );
}
