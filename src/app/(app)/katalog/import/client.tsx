"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Undo2 } from "lucide-react";
import Select from "@/components/select";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import { MAX_IMPORT_ROWS } from "@/lib/catalog-import-core";
import type { ImportPlan, PlannedRow } from "@/lib/catalog-import-core";

interface Batch {
  id: string;
  fileName: string;
  status: string;
  createdAt: string;
  summary: { created?: number; updated?: number; lots?: number; errors?: number };
}

const ACTION: Record<PlannedRow["action"], { label: string; cls: string }> = {
  create: { label: "Yangi", cls: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
  update: { label: "Yangilanadi", cls: "bg-blue-50 text-blue-700 border border-blue-200" },
  unchanged: { label: "O'zgarmagan", cls: "bg-slate-100 text-slate-700 border border-slate-200" },
  error: { label: "Xato", cls: "bg-rose-50 text-danger border border-rose-200" },
};

export default function ImportClient({ warehouses, canEditPrices }: { warehouses: { id: string; name: string }[]; canEditPrices: boolean }) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [file, setFile] = useState<File | null>(null);
  const [warehouseId, setWarehouseId] = useState("");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: number; updated: number; unchanged: number; skipped: number; lots: number } | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const inflight = useRef(false);

  const loadBatches = useCallback(async () => {
    const r = await fetch("/api/catalog-import").then((x) => x.json()).catch(() => null);
    if (r?.ok) setBatches(r.data.batches);
  }, []);
  useEffect(() => {
    let alive = true;
    fetch("/api/catalog-import")
      .then((x) => x.json())
      .then((r) => alive && r?.ok && setBatches(r.data.batches))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  async function send(mode: "preview" | "apply") {
    if (!file || inflight.current) return;
    inflight.current = true;
    setBusy(mode);
    setErr(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("mode", mode);
      if (warehouseId) fd.set("warehouseId", warehouseId);
      const res = await fetch("/api/catalog-import", { method: "POST", body: fd });
      const d = await res.json();
      if (!d.ok) {
        setPlan(null);
        setErr(d.error?.message ?? "Yuklab bo'lmadi");
        return;
      }
      setPlan(d.data.plan);
      setNote(d.data.sameFileNote ?? null);
      if (mode === "apply") {
        setResult(d.data.result);
        toast.success(d.data.result ? "Import yakunlandi" : "Yozadigan o'zgarish yo'q");
        void loadBatches();
        router.refresh();
      } else setResult(null);
    } catch {
      setErr("Tarmoq xatosi - qaytadan urinib ko'ring");
    } finally {
      inflight.current = false;
      setBusy(null);
    }
  }

  async function undo(b: Batch) {
    const ok = await confirm(`"${b.fileName}" importini qaytarasizmi? Yangi mahsulotlar va kirim partiyalari o'chiriladi (agar ishlatilmagan bo'lsa), o'zgargan narxlar eski holiga qaytadi.`, {
      title: "Importni qaytarish",
      confirmLabel: "Qaytarish",
      danger: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/catalog-import/${b.id}/undo`, { method: "POST" });
    const d = await res.json();
    if (!d.ok) return void alert(d.error?.message ?? "Qaytarib bo'lmadi");
    toast.success("Import qaytarildi");
    void loadBatches();
    router.refresh();
  }

  const writable = plan ? plan.counts.create + plan.counts.update : 0;
  const rows = plan ? (onlyProblems ? plan.rows.filter((r) => r.errors.length || r.warnings.length) : plan.rows) : [];

  return (
    <div className="space-y-4">
      <div className="panel p-4 space-y-3">
        <h3 className="font-bold text-[15px]">1. Shablon va fayl</h3>
        <p className="text-xs text-ink-soft">
          Google Sheets&apos;dan: Fayl - Yuklab olish - Excel (.xlsx) yoki CSV, so&apos;ng shu yerga yuklang. Birinchi qator - ustun nomlari (SKU va Nomi majburiy). Bir faylda ko&apos;pi bilan {MAX_IMPORT_ROWS} qator, 5 MB.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href="/api/catalog-import/template?format=xlsx" className="btn-soft" download>
            <Download size={14} aria-hidden /> Shablon (Excel)
          </a>
          <a href="/api/catalog-import/template?format=csv" className="btn-soft" download>
            <Download size={14} aria-hidden /> Shablon (CSV)
          </a>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-ink-soft mb-1" htmlFor="imp-file">Fayl</label>
            <input
              id="imp-file"
              type="file"
              accept=".xlsx,.xls,.csv,.txt"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setPlan(null);
                setResult(null);
                setErr(null);
              }}
              className="w-full text-[13px] file:mr-3 file:btn-soft"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-soft mb-1">Qoldiq qaysi omborga (faylda &quot;Ombor&quot; ustuni bo&apos;lmasa)</label>
            <Select
              value={warehouseId}
              onChange={(v) => {
                setWarehouseId(v);
                setPlan(null);
              }}
              placeholder="Tanlang"
              aria-label="Ombor"
              options={[{ value: "", label: "Tanlanmagan" }, ...warehouses.map((w) => ({ value: w.id, label: w.name }))]}
            />
          </div>
        </div>
        {!canEditPrices && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Narx ustunlari o&apos;tkazib yuboriladi: narxni faqat rahbar (ruxsat: Katalog - narx o&apos;zgartirish) yuklay oladi.
          </p>
        )}
        <div className="flex items-center gap-2">
          <button type="button" className="btn-primary" disabled={!file || busy !== null} aria-busy={busy === "preview"} onClick={() => void send("preview")}>
            <FileSpreadsheet size={14} aria-hidden /> Tekshirish
          </button>
          {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        </div>
      </div>

      {plan && (
        <div className="panel overflow-hidden" data-testid="import-preview">
          <div className="px-5 py-3 border-b border-border flex flex-wrap items-center gap-2 justify-between">
            <h3 className="font-bold text-[15px]">2. Oldindan ko&apos;rish ({plan.counts.total} qator)</h3>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <span className={`chip ${ACTION.create.cls}`}>Yangi: {plan.counts.create}</span>
              <span className={`chip ${ACTION.update.cls}`}>Yangilanadi: {plan.counts.update}</span>
              <span className={`chip ${ACTION.unchanged.cls}`}>O&apos;zgarmagan: {plan.counts.unchanged}</span>
              <span className={`chip ${ACTION.error.cls}`}>Xato: {plan.counts.error}</span>
              <span className="chip bg-panel-2 border border-border">Kirim (partiya): {plan.counts.stockLots}</span>
            </div>
          </div>
          {note && <p className="px-5 py-2 text-xs text-ink-soft border-b border-border">{note}</p>}
          {plan.unknownColumns.length > 0 && (
            <p className="px-5 py-2 text-xs text-amber-700 bg-amber-50 border-b border-amber-200">
              Tanilmagan ustunlar o&apos;tkazib yuborildi: {plan.unknownColumns.join(", ")}
            </p>
          )}
          <label className="flex items-center gap-2 px-5 py-2 text-xs border-b border-border cursor-pointer">
            <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} className="w-4 h-4" />
            Faqat xato va ogohlantirishlar
          </label>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0">
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-4 py-2">Qator</th>
                  <th className="text-left px-4 py-2">SKU</th>
                  <th className="text-left px-4 py-2">Nomi</th>
                  <th className="text-left px-4 py-2">Holat</th>
                  <th className="text-right px-4 py-2">Qoldiq</th>
                  <th className="text-left px-4 py-2">Izoh</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.row} className="border-b border-border last:border-0 align-top">
                    <td className="px-4 py-2 tabular-nums text-ink-soft">{r.row}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.sku || "-"}</td>
                    <td className="px-4 py-2">{r.name || "-"}</td>
                    <td className="px-4 py-2"><span className={`chip whitespace-nowrap ${ACTION[r.action].cls}`}>{ACTION[r.action].label}</span></td>
                    <td className="px-4 py-2 text-right tabular-nums">{r.qty ?? "-"}</td>
                    <td className="px-4 py-2 text-xs">
                      {r.errors.map((e) => <p key={e} className="text-danger font-semibold">{e}</p>)}
                      {r.warnings.map((w) => <p key={w} className="text-ink-soft">{w}</p>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3 border-t border-border flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn-primary"
              disabled={busy !== null || writable === 0 || result !== null}
              aria-busy={busy === "apply"}
              onClick={() => void send("apply")}
            >
              Yuklash ({writable} ta qator)
            </button>
            {plan.counts.error > 0 && <span className="text-xs text-ink-soft">Xatoli {plan.counts.error} ta qator yozilmaydi, qolganlari yoziladi. Faylni tuzatib qayta yuklash xavfsiz.</span>}
            {writable === 0 && <span className="text-xs text-ink-soft">Yozadigan o&apos;zgarish yo&apos;q</span>}
          </div>
        </div>
      )}

      {result && (
        <div className="panel p-4" data-testid="import-result">
          <h3 className="font-bold text-[15px] mb-2">3. Natija</h3>
          <ul className="text-sm space-y-0.5">
            <li>Yangi mahsulot: <b>{result.created}</b></li>
            <li>Yangilandi: <b>{result.updated}</b></li>
            <li>O&apos;zgarmagan: <b>{result.unchanged}</b></li>
            <li>Kirim (partiya) yozildi: <b>{result.lots}</b></li>
            <li>Xato sababli o&apos;tkazib yuborildi: <b>{result.skipped}</b></li>
          </ul>
        </div>
      )}

      <div className="panel overflow-hidden">
        <div className="px-5 py-3 border-b border-border">
          <h3 className="font-bold text-[15px]">Import tarixi</h3>
        </div>
        {batches.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-soft">Hali import qilinmagan</p>
        ) : (
          <ul className="divide-y divide-border">
            {batches.map((b) => (
              <li key={b.id} className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{b.fileName}</p>
                  <p className="text-xs text-ink-soft">
                    {new Date(b.createdAt).toLocaleString("ru-RU")} - yangi {b.summary.created ?? 0}, yangilandi {b.summary.updated ?? 0}, kirim {b.summary.lots ?? 0}
                    {b.status === "UNDONE" ? " - QAYTARILGAN" : ""}
                  </p>
                </div>
                {b.status === "APPLIED" && (
                  <button type="button" className="btn-soft" onClick={() => void undo(b)}>
                    <Undo2 size={14} aria-hidden /> Qaytarish
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {Dialog}
    </div>
  );
}
