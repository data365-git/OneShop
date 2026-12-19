import { redirect } from "next/navigation";
import { MapPin, Phone, Truck, CalendarClock } from "lucide-react";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import { getSession, hasPermission } from "@/lib/auth";
import { listCourierDeliveries } from "@/lib/courier";
import { formatDate, formatPhone } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function MyDeliveriesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasPermission(session, "delivery.read")) redirect("/");
  const rows = await listCourierDeliveries(session.id);
  const active = rows.filter((r) => !r.done);
  const done = rows.filter((r) => r.done);

  const card = (r: (typeof rows)[number]) => (
    <article key={r.id} className={`panel p-4 ${r.done ? "opacity-70" : ""}`} data-delivery={r.orderNumber}>
      <header className="flex flex-wrap items-center gap-2 mb-2">
        <h2 className="text-[16px] font-bold">{r.clientName}</h2>
        <span className="text-[12px] text-ink-soft">{r.orderNumber}</span>
        <span className={`chip ml-auto ${r.done ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>{r.statusLabel}</span>
      </header>
      <div className="grid gap-2 text-[14px]">
        <p className="flex items-start gap-2">
          <MapPin size={16} aria-hidden className="mt-0.5 shrink-0 text-ink-soft" />
          <span>{r.address ?? <span className="text-ink-soft">Manzil kiritilmagan</span>}</span>
        </p>
        {r.phone && (
          <a href={`tel:${r.phone}`} className="inline-flex items-center gap-2 py-1 font-semibold text-primary w-fit">
            <Phone size={16} aria-hidden /> {formatPhone(r.phone)}
          </a>
        )}
        {r.expectedAt && (
          <p className="flex items-center gap-2 text-ink-soft">
            <CalendarClock size={16} aria-hidden /> {formatDate(new Date(r.expectedAt))}
          </p>
        )}
        {r.note && <p className="text-ink-soft text-[13px]">{r.note}</p>}
      </div>
      {r.mapUrl && (
        <a href={r.mapUrl} target="_blank" rel="noopener noreferrer" className="btn-primary mt-3 inline-flex items-center gap-2 min-h-11">
          <MapPin size={16} aria-hidden /> Xaritada ochish
        </a>
      )}
    </article>
  );

  return (
    <div className="max-w-[760px]">
      <PageHeader title="Mening yetkazishlarim" subtitle={`${active.length} ta yetkazish kutmoqda`} back={false} />
      {rows.length === 0 ? (
        <div className="panel">
          <EmptyState title="Hozircha yetkazish yo'q" message="Sizga yetkazish biriktirilsa, shu yerda chiqadi" icon={<Truck size={22} />} />
        </div>
      ) : (
        <div className="grid gap-3">
          {active.map(card)}
          {done.length > 0 && <h3 className="text-[12px] font-bold uppercase tracking-wider text-ink-soft mt-3">So&apos;nggi yetkazilganlar</h3>}
          {done.map(card)}
        </div>
      )}
    </div>
  );
}
