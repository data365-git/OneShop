"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  isValid,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAnchoredMenu } from "./use-anchored-menu";

const WEEKDAYS = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];
const MONTHS = [
  "Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun",
  "Iyul", "Avgust", "Sentyabr", "Oktyabr", "Noyabr", "Dekabr",
];

interface Props {
  value: string; // "YYYY-MM-DD" yoki ""
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
  /** Maydon nomi (ekran o'quvchi uchun), masalan «Sana: dan» */
  ariaLabel?: string;
}

const toText = (v: string) => {
  if (!v) return "";
  const d = parseISO(v);
  return isValid(d) ? format(d, "dd.MM.yyyy") : "";
};

/** «25.12.2026», «25/12/26», «25122026», «2026-12-25» -> "2026-12-25" (noto'g'ri bo'lsa null) */
export function parseTypedDate(text: string): string | null {
  const t = text.trim();
  if (!t) return "";
  let d: number, m: number, y: number;
  let match = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    match = t.match(/^(\d{1,2})[./\-\s](\d{1,2})[./\-\s](\d{2}|\d{4})$/) ?? t.match(/^(\d{2})(\d{2})(\d{4}|\d{2})$/);
    if (!match) return null;
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (y < 100) y += 2000;
  }
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return format(date, "yyyy-MM-dd");
}

const dayLabel = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

// Native <input type="date"> ochilganda OS'ning o'z kalendari chiqadi —
// platformalar orasida stil bermasa bo'lmaydi. Shu uchun o'zimizning
// kalendarimiz. Sanani yozib ham kiritsa bo'ladi (kk.oo.yyyy), kalendarda
// strelkalar bilan yuriladi, «Bugun» - bir bosishda.
export default function DatePicker({
  value,
  onChange,
  placeholder = "Sana tanlang",
  className,
  disabled,
  id,
  ariaLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  const selectedDate = value ? parseISO(value) : null;
  const [viewMonth, setViewMonth] = useState(() => selectedDate ?? new Date());
  const [focusDay, setFocusDay] = useState<Date>(() => selectedDate ?? new Date());
  const [text, setText] = useState(() => toText(value));
  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    setText(toText(value));
  }
  const rootRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // Kalendar klaviaturadan ochilgan/boshqarilayotgan bo'lsa - fokus kunga o'tadi
  const gridFocus = useRef(false);

  // Modal yoki overflow konteyner ichida kesilmasin (fixed, Select kabi)
  useAnchoredMenu(open, fieldRef, menuRef, [viewMonth], 400);

  function openCalendar(focusGrid = false) {
    const base = selectedDate && isValid(selectedDate) ? selectedDate : new Date();
    setViewMonth(base);
    setFocusDay(base);
    gridFocus.current = focusGrid;
    setOpen(true);
  }

  function close(returnFocus = false) {
    setOpen(false);
    gridFocus.current = false;
    if (returnFocus) inputRef.current?.focus();
  }

  function pick(d: Date) {
    onChange(format(d, "yyyy-MM-dd"));
    close(true);
  }

  function commitText() {
    const parsed = parseTypedDate(text);
    if (parsed === null) setText(toText(value));
    else if (parsed !== value) onChange(parsed);
    else setText(toText(value));
  }

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Faol kunni fokuslash (strelkalar bilan yurilganda)
  useEffect(() => {
    if (!open || !gridFocus.current) return;
    const key = format(focusDay, "yyyy-MM-dd");
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${key}"]`)?.focus({ preventScroll: true });
  }, [open, focusDay, viewMonth]);

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(viewMonth), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(viewMonth), { weekStartsOn: 1 });
    const out: Date[] = [];
    let d = start;
    while (d <= end) {
      out.push(d);
      d = addDays(d, 1);
    }
    return out;
  }, [viewMonth]);

  function moveFocus(next: Date) {
    gridFocus.current = true;
    setFocusDay(next);
    if (!isSameMonth(next, viewMonth)) setViewMonth(next);
  }

  function onGridKey(e: KeyboardEvent<HTMLDivElement>) {
    const map: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focusDay, -1),
      ArrowRight: () => addDays(focusDay, 1),
      ArrowUp: () => addDays(focusDay, -7),
      ArrowDown: () => addDays(focusDay, 7),
      PageUp: () => subMonths(focusDay, 1),
      PageDown: () => addMonths(focusDay, 1),
      Home: () => startOfWeek(focusDay, { weekStartsOn: 1 }),
      End: () => endOfWeek(focusDay, { weekStartsOn: 1 }),
    };
    const fn = map[e.key];
    if (!fn) return;
    e.preventDefault();
    moveFocus(fn());
  }

  // Esc faqat kalendarni yopadi - ota oyna (Modal) ochiq qoladi
  function onRootKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      close(true);
    }
  }

  function onInputKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      commitText();
      if (open) close();
    } else if (e.key === "ArrowDown" && (e.altKey || !open)) {
      e.preventDefault();
      openCalendar(true);
    } else if (e.key === "ArrowDown" && open) {
      e.preventDefault();
      gridFocus.current = true;
      moveFocus(focusDay);
    } else if (e.key === "Tab" && open) {
      setOpen(false);
    }
  }

  const label = ariaLabel ?? placeholder;

  return (
    <div ref={rootRef} className="relative" onKeyDown={onRootKey}>
      <div
        ref={fieldRef}
        className={cn(
          "w-full flex items-center justify-between gap-1 pl-3 pr-1 py-2 rounded-xl border bg-panel text-left text-sm transition",
          "border-border hover:border-primary/40 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15",
          disabled && "opacity-50 cursor-not-allowed",
          open && "border-primary ring-2 ring-primary/15",
          className
        )}
      >
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          value={text}
          placeholder={placeholder}
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d./\-\s]/g, "").slice(0, 10);
            setText(v);
            // To'liq yozilgan sana darhol qo'llanadi
            if (/^\d{2}\.\d{2}\.\d{4}$/.test(v)) {
              const parsed = parseTypedDate(v);
              if (parsed && parsed !== value) onChange(parsed);
            }
          }}
          onBlur={(e) => {
            // Kalendarning o'ziga o'tilsa - matnni hali qo'llamaymiz
            if (rootRef.current?.contains(e.relatedTarget as Node)) return;
            commitText();
          }}
          onClick={() => !open && openCalendar(false)}
          onKeyDown={onInputKey}
          className="min-w-0 flex-1 bg-transparent p-0 border-0 outline-none focus:outline-none focus:shadow-none tabular-nums placeholder:text-ink-soft disabled:cursor-not-allowed"
          style={{ boxShadow: "none" }}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => (open ? close(true) : openCalendar(true))}
          aria-label="Kalendarni ochish"
          className="w-7 h-7 shrink-0 grid place-items-center rounded-lg text-ink-soft hover:text-ink hover:bg-panel-2 disabled:cursor-not-allowed"
        >
          <Calendar size={15} aria-hidden />
        </button>
      </div>

      {open && (
        <div
          ref={menuRef}
          role="dialog"
          aria-label="Sana tanlash"
          style={{ position: "fixed", visibility: "hidden" }}
          className="z-[70] w-72 rounded-xl border border-border bg-panel shadow-pop p-3 animate-fadeIn"
        >
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => setViewMonth((m) => subMonths(m, 1))}
              aria-label="Oldingi oy"
              className="w-9 h-9 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft"
            >
              <ChevronLeft size={16} aria-hidden />
            </button>
            <p className="text-sm font-semibold text-ink" aria-live="polite">
              {MONTHS[viewMonth.getMonth()]} {viewMonth.getFullYear()}
            </p>
            <button
              type="button"
              onClick={() => setViewMonth((m) => addMonths(m, 1))}
              aria-label="Keyingi oy"
              className="w-9 h-9 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft"
            >
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>

          <div ref={gridRef} role="group" aria-label={`${MONTHS[viewMonth.getMonth()]} ${viewMonth.getFullYear()}`} onKeyDown={onGridKey} className="grid grid-cols-7 gap-y-1 text-center">
            {WEEKDAYS.map((w) => (
              <span key={w} aria-hidden className="text-[11px] font-semibold text-ink-soft py-1">
                {w}
              </span>
            ))}
            {days.map((d) => {
              const selected = !!selectedDate && isSameDay(d, selectedDate);
              const inMonth = isSameMonth(d, viewMonth);
              const focusable = isSameDay(d, focusDay) && isSameMonth(focusDay, viewMonth);
              return (
                <button
                  key={d.toISOString()}
                  type="button"
                  data-date={format(d, "yyyy-MM-dd")}
                  tabIndex={focusable ? 0 : -1}
                  aria-label={dayLabel(d)}
                  aria-pressed={selected}
                  aria-current={isToday(d) ? "date" : undefined}
                  onClick={() => pick(d)}
                  className={cn(
                    "mx-auto w-8 h-8 rounded-lg text-sm transition",
                    !inMonth && "text-ink-soft/40",
                    inMonth && !selected && "text-ink hover:bg-panel-2",
                    selected && "bg-primary text-white font-semibold",
                    !selected && isToday(d) && "ring-1 ring-primary/50"
                  )}
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => pick(new Date())}
              className="flex-1 text-center text-xs font-semibold text-primary hover:bg-accent-soft rounded-lg py-1.5"
            >
              Bugun
            </button>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  close(true);
                }}
                className="flex-1 text-center text-xs text-ink-soft hover:text-danger hover:bg-panel-2 rounded-lg py-1.5"
              >
                Tozalash
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
