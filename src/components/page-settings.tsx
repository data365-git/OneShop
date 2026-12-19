"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Columns3,
  FileSpreadsheet,
  GripVertical,
  KanbanSquare,
  LayoutGrid,
  List,
  Printer,
  RotateCcw,
  Settings,
  Table2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EXPORT_ALL_SIZE } from "@/lib/page-size";
import { useDialog } from "@/components/use-dialog";
import { hiddenKeys, orderedKeys, readPrefs, usePagePrefs, writePrefs } from "@/lib/page-settings";

export interface PageSettingsConfig {
  /** Sahifa kaliti - sozlamalar shu bilan saqlanadi, jadvalda `data-page-table` */
  pageKey: string;
  /** Excel fayl nomi uchun */
  title?: string;
  views?: { key: string; label: string; icon?: "table" | "cards" | "kanban" | "calendar" | "list" }[];
  defaultView?: string;
  sorts?: { key: string; label: string }[];
  defaultSort?: string;
  sizes?: number[];
  defaultSize?: number;
  /**
   * Ma'lum ustunlar (klient jadvali `usePageColumns` bilan o'qiydi) - ko'rsatish
   * va tartibini o'zgartirish mumkin. Berilmasa, ustunlar sahifadagi jadval
   * sarlavhasidan olinadi va faqat yashirish mumkin bo'ladi.
   */
  columns?: { key: string; label: string; hidden?: boolean }[];
  /** Ustunlar bo'limini ko'rsatmaslik (masalan kanban ko'rinishida) */
  noColumns?: boolean;
}

const VIEW_ICON = { table: Table2, cards: LayoutGrid, kanban: KanbanSquare, calendar: CalendarDays, list: List };

const SEG = "flex gap-1 p-1 rounded-xl bg-panel-2 border border-border";
const segBtn = (on: boolean) =>
  cn(
    "flex-1 inline-flex items-center justify-center gap-1.5 min-h-8 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors",
    on ? "bg-panel text-ink shadow-sm" : "text-ink-soft hover:text-ink"
  );

// Server jadvali uchun ustunlar - sarlavhadagi matndan (kalit = matn)
function domColumns(pageKey: string): { key: string; label: string }[] {
  const table = document.querySelector(`table[data-page-table="${pageKey}"]`);
  if (!table) return [];
  const ths = Array.from(table.querySelectorAll("thead tr:first-child > th"));
  return ths
    .map((th, i) => ({ key: `${i + 1}`, label: (th as HTMLElement).innerText.trim() }))
    .filter((c) => c.label && !c.label.match(/^\s*$/));
}

/** Server jadvalida yashirilgan ustunlar uchun CSS (nth-child) */
export function PageTableStyle({ pageKey }: { pageKey: string }) {
  const prefs = usePagePrefs(pageKey);
  const nums = (prefs.hidden ?? []).filter((k) => /^\d+$/.test(k));
  if (nums.length === 0) return null;
  const css = nums
    .map((n) => `table[data-page-table="${pageKey}"] tr > :nth-child(${n}):not([colspan]){display:none}`)
    .join("\n");
  return <style>{css}</style>;
}

// Katak matni: blok elementlar (div, p, br) orasiga bo'shliq - "14.12.2026" va
// "18:21" ikki qatorda bo'lsa Excel'da yopishib qolmasin
function cellText(el: Element): string {
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll("br, div, p, li").forEach((n) => n.after(" "));
  return c.textContent ?? "";
}

// Hamma qatori bo'sh ustun (masalan "Amallar" - faqat tugmalar) Excel'ga tushmaydi
function dropEmptyColumns(rows: (string | number)[][]): (string | number)[][] {
  if (rows.length < 2) return rows;
  const width = rows[0].length;
  const keep = Array.from({ length: width }, (_, i) => i).filter((i) =>
    rows.slice(1).some((r) => r.length === width && r[i] !== "" && r[i] !== undefined)
  );
  if (keep.length === width) return rows;
  return rows.map((r) => (r.length === width ? keep.map((i) => r[i]) : r));
}

function cellValue(text: string): string | number {
  const t = text.replace(/\s+/g, " ").trim();
  // "1 046 669 so'm", "+3 823 756 so'm", "-12 000" - Excel'da son bo'lib tushsin
  const m = t.match(/^([+-]?)[\s$€₽]*([\d\s  ]+(?:[.,]\d+)?)\s*(so'm)?$/);
  if (m) {
    const n = Number(m[2].replace(/[\s  ]/g, "").replace(",", "."));
    if (!Number.isNaN(n) && m[2].replace(/\D/g, "").length < 16) return m[1] === "-" ? -n : n;
  }
  return t;
}

function tableRows(table: Element): (string | number)[][] {
  const rows: (string | number)[][] = [];
  table.querySelectorAll("tr").forEach((tr) => {
    const cells = Array.from(tr.children) as HTMLElement[];
    const row = cells
      .filter((c) => getComputedStyle(c).display !== "none" && !c.hasAttribute("data-noexport"))
      .map((c) =>
        tr.parentElement?.tagName === "THEAD" ? (c.textContent ?? "").replace(/\s+/g, " ").trim() : cellValue(c.innerText)
      );
    if (row.some((v) => v !== "")) rows.push(row);
  });
  return dropEmptyColumns(rows);
}

const norm = (t: string) => t.replace(/\s+/g, " ").trim();

// Ekrandagi (ko'rinadigan) ustun sarlavhalari - yashirilgan ustunlar tushmaydi
function visibleLabels(table: Element): string[] {
  const head = table.querySelector("thead tr");
  if (!head) return [];
  return (Array.from(head.children) as HTMLElement[])
    .filter((c) => getComputedStyle(c).display !== "none" && !c.hasAttribute("data-noexport"))
    // textContent, innerText emas: innerText CSS (uppercase) ni qo'llaydi va
    // serverdan olingan nusxadagi sarlavha bilan mos kelmay qoladi
    .map((c) => norm(c.textContent ?? ""));
}

// Serverdan olingan (DOM'ga qo'yilmagan) jadvaldan - faqat ekrandagi ko'rinadigan
// ustunlar va ularning tartibida. Ustun sarlavha matni bo'yicha topiladi
// (takror sarlavha - nechanchi uchrashi bo'yicha). Topilmasa - null.
function remoteRows(table: Element, labels: string[]): (string | number)[][] | null {
  const head = table.querySelector("thead tr");
  if (!head || labels.length === 0) return null;
  const heads = Array.from(head.children).map((c) => norm(c.textContent ?? ""));
  const seen = new Map<string, number>();
  const idx: number[] = [];
  for (const l of labels) {
    const nth = seen.get(l) ?? 0;
    seen.set(l, nth + 1);
    let found = -1;
    let count = 0;
    for (let i = 0; i < heads.length; i++) {
      if (heads[i] === l && count++ === nth) {
        found = i;
        break;
      }
    }
    if (found < 0) return null;
    idx.push(found);
  }
  const rows: (string | number)[][] = [labels];
  table.querySelectorAll("tbody tr, tfoot tr").forEach((tr) => {
    const cells = Array.from(tr.children) as HTMLElement[];
    const row =
      cells.length === heads.length
        ? idx.map((i) => cellValue(cellText(cells[i])))
        : cells.filter((c) => !c.hasAttribute("data-noexport")).map((c) => cellValue(cellText(c)));
    if (row.some((v) => v !== "")) rows.push(row);
  });
  return dropEmptyColumns(rows);
}

// Sahifalangan ro'yxatda joriy URL `size=all` bilan qayta so'raladi (server
// qattiq qopqoq bilan hamma qatorni qaytaradi) va undagi jadval o'qiladi.
async function fetchAllTables(pageKey: string): Promise<Element[] | null> {
  const url = new URL(window.location.href);
  url.searchParams.set("size", "all");
  url.searchParams.delete("page");
  const res = await fetch(url.toString(), { credentials: "same-origin", headers: { Accept: "text/html" } });
  if (!res.ok) return null;
  const doc = new DOMParser().parseFromString(await res.text(), "text/html");
  const tables = Array.from(doc.querySelectorAll(`table[data-page-table="${pageKey}"]`));
  return tables.length > 0 ? tables : null;
}

// Sahifada nechta jadval bo'lsa (masalan Hisobotlar) - har biri alohida varaq
// (`data-sheet` - varaq nomi). `all` - ro'yxat sahifalangan: barcha filtrlangan
// qatorlar yuklanadi; bo'lmasa joriy sahifa bilan cheklanib "fallback" qaytadi.
async function exportExcel(pageKey: string, title: string, all: boolean): Promise<"ok" | "fallback" | "empty"> {
  const tables = Array.from(document.querySelectorAll(`table[data-page-table="${pageKey}"]`));
  if (tables.length === 0) return "empty";
  let remote: (string | number)[][][] | null = null;
  if (all) {
    try {
      const fetched = await fetchAllTables(pageKey);
      if (fetched && fetched.length >= tables.length) {
        const rs = tables.map((t, i) => remoteRows(fetched[i], visibleLabels(t)));
        if (rs.every((r): r is (string | number)[][] => !!r)) remote = rs;
      }
    } catch {
      remote = null;
    }
  }
  const sheets = tables
    .map((t, i) => ({
      name: (t as HTMLElement).dataset.sheet || (tables.length > 1 ? `${title} ${i + 1}` : title),
      rows: remote ? remote[i] : tableRows(t),
    }))
    .filter((s) => s.rows.length > 0);
  if (sheets.length === 0) return "empty";
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  for (const sh of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sh.rows);
    ws["!cols"] = sh.rows[0].map((_, i) => ({
      wch: Math.min(40, Math.max(8, ...sh.rows.map((r) => String(r[i] ?? "").length + 2))),
    }));
    XLSX.utils.book_append_sheet(wb, ws, sh.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Ro'yxat");
  }
  const day = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${title.toLowerCase().replace(/[^a-z0-9'-]+/gi, "-")}-${day}.xlsx`);
  return all && !remote ? "fallback" : "ok";
}

export default function PageSettings({
  pageKey,
  title = "Ro'yxat",
  views,
  defaultView,
  sorts,
  defaultSort,
  sizes,
  defaultSize,
  columns,
  noColumns,
}: PageSettingsConfig) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const prefs = usePagePrefs(pageKey);
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{ key: string; label: string }[]>([]);
  const [drag, setDrag] = useState<string | null>(null);
  const [note, setNote] = useState("");
  // Ro'yxat sahifalangan bo'lsa Excel barcha filtrlangan qatorlarni oladi (jami - belgi uchun)
  const [paged, setPaged] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const { alert, Dialog } = useDialog();
  const box = useRef<HTMLDivElement>(null);

  const cols = columns ?? found;
  const canReorder = !!columns;

  const view = sp.get("view") ?? defaultView;
  const sort = sp.get("sort") ?? defaultSort;
  const size = sp.get("size") ?? (defaultSize ? String(defaultSize) : undefined);

  // URL'da tanlov bo'lmasa - foydalanuvchining oxirgi tanlovini tiklaymiz
  useEffect(() => {
    const saved = readPrefs(pageKey);
    const patch: Record<string, string> = {};
    if (views && saved.view && !sp.get("view") && saved.view !== defaultView && views.some((v) => v.key === saved.view)) patch.view = saved.view;
    if (sorts && saved.sort && !sp.get("sort") && saved.sort !== defaultSort && sorts.some((s) => s.key === saved.sort)) patch.sort = saved.sort;
    if (sizes && saved.size && !sp.get("size") && saved.size !== String(defaultSize) && sizes.includes(Number(saved.size))) patch.size = saved.size;
    if (Object.keys(patch).length === 0) return;
    const params = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) params.set(k, v);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    // faqat sahifa ochilganda bir marta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggleOpen() {
    if (!open && !columns) setFound(domColumns(pageKey));
    if (!open) {
      const pg = document.querySelector<HTMLElement>("[data-pagination]");
      setPaged(!!pg);
      const t = Number(pg?.dataset.total);
      setTotal(pg && Number.isFinite(t) && t > 0 ? t : null);
    }
    setNote("");
    setOpen(!open);
  }

  function setParam(key: "view" | "sort" | "size", value: string, def?: string) {
    const params = new URLSearchParams(sp.toString());
    if (value === def) params.delete(key);
    else params.set(key, value);
    params.delete("page");
    writePrefs(pageKey, { [key]: value });
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const order = orderedKeys(
    cols.map((c) => c.key),
    prefs.order
  );
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const hidden = hiddenKeys(prefs, cols);

  function toggleCol(key: string) {
    const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
    // Hammasini yashirib bo'lmaydi
    if (next.filter((k) => byKey.has(k)).length >= cols.length) return;
    writePrefs(pageKey, { hidden: next });
  }

  function move(key: string, to: number) {
    const next = order.filter((k) => k !== key);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, key);
    writePrefs(pageKey, { order: next });
  }

  function reset() {
    writePrefs(pageKey, null);
    const params = new URLSearchParams(sp.toString());
    ["view", "sort", "size", "page"].forEach((k) => params.delete(k));
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    setOpen(false);
  }

  async function onExport() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await exportExcel(pageKey, title, paged);
      if (res === "empty") {
        setNote("Bu ko'rinishda eksport qilinadigan jadval yo'q - «Jadval» ko'rinishiga o'ting.");
        return;
      }
      setOpen(false);
      if (res === "fallback") {
        alert("Barcha qatorlarni olib bo'lmadi - Excel faylga faqat shu sahifadagi qatorlar yozildi. Qayta urinib ko'ring.", "Excel");
      }
    } finally {
      setBusy(false);
    }
  }

  function onPrint() {
    setOpen(false);
    setTimeout(() => window.print(), 50);
  }

  const showCols = !noColumns && cols.length > 0;

  return (
    <div className="relative" ref={box} data-print-hide>
      <PageTableStyle pageKey={pageKey} />
      {Dialog}
      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-label="Sahifa sozlamalari"
        title="Sahifa sozlamalari"
        className={cn(
          "h-[42px] w-[42px] grid place-items-center rounded-xl border bg-panel transition-colors",
          open ? "border-primary text-primary" : "border-border text-ink-soft hover:text-ink hover:border-slate-300"
        )}
      >
        <Settings size={17} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Sahifa sozlamalari"
          className="absolute right-0 top-[calc(100%+6px)] z-40 w-[300px] max-w-[calc(100vw-32px)] max-h-[min(78vh,640px)] overflow-y-auto rounded-2xl border border-border bg-panel shadow-pop p-3 space-y-3 animate-fadeIn"
        >
          {views && views.length > 1 && (
            <Section label="Ko'rinish">
              <div className={SEG}>
                {views.map((v) => {
                  const Icon = VIEW_ICON[v.icon ?? "table"];
                  return (
                    <button key={v.key} type="button" className={segBtn(view === v.key)} onClick={() => setParam("view", v.key, defaultView)}>
                      <Icon size={14} /> {v.label}
                    </button>
                  );
                })}
              </div>
            </Section>
          )}

          {sorts && sorts.length > 0 && (
            <Section label="Saralash">
              <div className="space-y-0.5">
                {sorts.map((s) => (
                  <label key={s.key} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-panel-2 text-[13px] cursor-pointer">
                    <input
                      type="radio"
                      name={`sort-${pageKey}`}
                      checked={sort === s.key}
                      onChange={() => setParam("sort", s.key, defaultSort)}
                      className="accent-primary"
                    />
                    {s.label}
                  </label>
                ))}
              </div>
            </Section>
          )}

          {sizes && sizes.length > 0 && (
            <Section label="Bir sahifada">
              <div className={SEG}>
                {sizes.map((n) => (
                  <button key={n} type="button" className={segBtn(size === String(n))} onClick={() => setParam("size", String(n), defaultSize ? String(defaultSize) : undefined)}>
                    {n}
                  </button>
                ))}
              </div>
            </Section>
          )}

          {showCols && (
            <Section label={canReorder ? "Ustunlar (sudrab tartiblang)" : "Ustunlar"} icon={<Columns3 size={12} />}>
              <ul className="space-y-0.5">
                {order.map((key, i) => {
                  const c = byKey.get(key);
                  if (!c) return null;
                  return (
                    <li
                      key={key}
                      draggable={canReorder}
                      onDragStart={() => setDrag(key)}
                      onDragOver={(e) => {
                        if (!drag || drag === key) return;
                        e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (drag && drag !== key) move(drag, order.filter((k) => k !== drag).indexOf(key) + (order.indexOf(drag) < i ? 1 : 0));
                        setDrag(null);
                      }}
                      onDragEnd={() => setDrag(null)}
                      className={cn(
                        "flex items-center gap-2 px-2 py-0.5 rounded-lg hover:bg-panel-2 text-[13px]",
                        drag === key && "opacity-50"
                      )}
                    >
                      {canReorder && <GripVertical size={14} className="text-ink-soft cursor-grab shrink-0" />}
                      <label className="flex items-center gap-2 flex-1 min-w-0 min-h-8 cursor-pointer">
                        <input type="checkbox" checked={!hidden.includes(key)} onChange={() => toggleCol(key)} className="accent-primary" />
                        <span className="truncate">{c.label}</span>
                      </label>
                      {canReorder && (
                        <span className="flex shrink-0">
                          <button
                            type="button"
                            disabled={i === 0}
                            onClick={() => move(key, i - 1)}
                            className="w-8 h-8 grid place-items-center rounded-md text-ink-soft hover:bg-panel hover:text-ink disabled:opacity-30"
                            aria-label={`Yuqoriga: ${c.label}`}
                          >
                            <ArrowUp size={14} aria-hidden />
                          </button>
                          <button
                            type="button"
                            disabled={i === order.length - 1}
                            onClick={() => move(key, i + 1)}
                            className="w-8 h-8 grid place-items-center rounded-md text-ink-soft hover:bg-panel hover:text-ink disabled:opacity-30"
                            aria-label={`Pastga: ${c.label}`}
                          >
                            <ArrowDown size={14} aria-hidden />
                          </button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}

          <div className="pt-2 border-t border-border space-y-0.5">
            <MenuItem icon={<FileSpreadsheet size={15} />} onClick={onExport}>
              {busy
                ? "Tayyorlanmoqda..."
                : paged && total
                  ? total > EXPORT_ALL_SIZE
                    ? `Excel ga yuklab olish (dastlabki ${EXPORT_ALL_SIZE} qator)`
                    : `Excel ga yuklab olish (barcha ${total} qator)`
                  : "Excel ga yuklab olish"}
            </MenuItem>
            <MenuItem icon={<Printer size={15} />} onClick={onPrint}>
              Chop etish
            </MenuItem>
            <MenuItem icon={<RotateCcw size={15} />} onClick={reset}>
              Standart ko&apos;rinishga qaytarish
            </MenuItem>
            {note && <p className="px-2 pt-1 text-xs text-danger">{note}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ label, icon, children }: { label: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 px-1 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-soft">
        {icon}
        {label}
      </p>
      {children}
    </div>
  );
}

function MenuItem({ icon, onClick, children }: { icon: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-[13px] font-semibold text-ink hover:bg-panel-2 text-left"
    >
      <span className="text-ink-soft">{icon}</span>
      {children}
    </button>
  );
}
