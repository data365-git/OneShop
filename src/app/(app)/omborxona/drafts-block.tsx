import { FileText } from "lucide-react";
import { formatDateTime } from "@/lib/utils";
import { OpenDraft } from "./stock-modals";

export interface DraftRow {
  id: string;
  number: string;
  updatedAt: Date;
  lines: number;
  supplier: string | null;
}

/** Kirim ro'yxati tepasidagi "Qoralamalar" bloki: ombor va moliyaga hali tegmagan kirimlar */
export default function DraftsBlock({ drafts }: { drafts: DraftRow[] }) {
  if (drafts.length === 0) return null;
  return (
    <section className="panel mb-4 overflow-hidden" aria-label="Qoralamalar">
      <div className="px-5 py-3 border-b border-border flex items-center gap-2">
        <FileText size={16} className="text-ink-soft" aria-hidden />
        <h3 className="font-bold text-[15px]">Qoralamalar ({drafts.length})</h3>
        <span className="text-xs text-ink-soft">Ombor va moliyaga ta&apos;sir qilmaydi - &quot;Kirim qilish&quot; bosilganda tasdiqlanadi</span>
      </div>
      <ul className="divide-y divide-border">
        {drafts.map((d) => (
          <li key={d.id}>
            <OpenDraft draftId={d.id} className="w-full text-left px-5 py-2.5 hover:bg-panel-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <span className="font-semibold text-[13px]">№ {d.number}</span>
              <span className="text-[13px]">{d.supplier ?? "Yetkazib beruvchisiz"} - {d.lines} ta mahsulot</span>
              <span className="text-xs text-ink-soft">{formatDateTime(d.updatedAt)}</span>
            </OpenDraft>
          </li>
        ))}
      </ul>
    </section>
  );
}
