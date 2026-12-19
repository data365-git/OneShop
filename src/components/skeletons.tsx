import Breadcrumbs from "@/components/breadcrumbs";
import { cn } from "@/lib/utils";

// Yuklanish skeletlari (loading.tsx va <Suspense fallback>). Ranglar
// tokenlardan, `animate-pulse` - «kamroq harakat» sozlamasida to'xtaydi
// (globals.css). Kengliklar qat'iy - server va brauzer bir xil chizadi.
//
//   app/(app)/buyurtmalar/loading.tsx:
//     export default function Loading() { return <PageSkeleton />; }

export function Bone({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-lg bg-border/70", className)} />;
}

/** Ekran o'quvchiga «yuklanmoqda» deydigan o'rov */
function Busy({ children, className, label = "Yuklanmoqda" }: { children: React.ReactNode; className?: string; label?: string }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

const WIDTHS = ["w-24", "w-40", "w-32", "w-20", "w-28", "w-36", "w-16", "w-44"];

/** Sarlavha (PageHeader) o'rnida */
export function HeaderSkeleton({ actions = 1 }: { actions?: number }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div className="space-y-2">
        <Bone className="h-7 w-56 max-w-[60vw]" />
        <Bone className="h-3.5 w-40" />
      </div>
      <div className="flex gap-2">
        {Array.from({ length: actions }, (_, i) => (
          <Bone key={i} className="h-9 w-28 rounded-xl" />
        ))}
      </div>
    </div>
  );
}

/** Qidiruv + «Filtrlar» qatori o'rnida */
export function ToolbarSkeleton() {
  return (
    <div className="mb-4 flex items-center gap-2">
      <Bone className="h-10 flex-1 rounded-xl" />
      <Bone className="h-10 w-24 rounded-xl" />
      <Bone className="h-10 w-10 rounded-xl" />
    </div>
  );
}

/** Jadval: sarlavha qatori + N ta qator */
export function TableSkeleton({ rows = 8, cols = 5, className }: { rows?: number; cols?: number; className?: string }) {
  return (
    <Busy className={cn("panel overflow-hidden", className)}>
      <div className="flex items-center gap-6 px-5 py-3 border-b border-border bg-panel-2">
        {Array.from({ length: cols }, (_, c) => (
          <Bone key={c} className={cn("h-3", c === cols - 1 ? "ml-auto w-16" : "w-20")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-6 px-5 py-3.5 border-b border-border last:border-0">
          {Array.from({ length: cols }, (_, c) => (
            <Bone
              key={c}
              className={cn("h-3.5", c === cols - 1 ? "ml-auto w-20" : WIDTHS[(r * 3 + c) % WIDTHS.length])}
            />
          ))}
        </div>
      ))}
    </Busy>
  );
}

/** Bitta KPI kartochka */
export function CardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("panel p-5 min-w-0", className)} aria-hidden>
      <div className="flex items-start justify-between mb-4">
        <Bone className="h-3.5 w-28" />
        <Bone className="h-8 w-8 rounded-xl" />
      </div>
      <Bone className="h-7 w-36" />
      <div className="flex items-end justify-between gap-3 mt-3 min-h-10">
        <Bone className="h-3 w-32" />
        <Bone className="h-8 w-24" />
      </div>
    </div>
  );
}

/** Ro'yxatli yoki grafikli panel (bosh sahifa bloklari) */
export function PanelSkeleton({ className, rows = 4, chart }: { className?: string; rows?: number; chart?: boolean }) {
  return (
    <div className={cn("panel p-5 min-w-0", className)} aria-hidden>
      <div className="flex items-center justify-between mb-4">
        <Bone className="h-4 w-36" />
        <Bone className="h-3.5 w-16" />
      </div>
      {chart ? (
        <Bone className="h-[260px] w-full rounded-xl" />
      ) : (
        <div className="space-y-2">
          {Array.from({ length: rows }, (_, i) => (
            <Bone key={i} className="h-11 w-full rounded-xl" />
          ))}
        </div>
      )}
    </div>
  );
}

/** KPI kartochkalari + 2 ta grafik paneli */
export function CardsSkeleton({ cards = 4, charts = true }: { cards?: number; charts?: boolean }) {
  return (
    <Busy>
      <div className={cn("grid grid-cols-1 md:grid-cols-2 gap-4 mb-6", cards >= 4 ? "lg:grid-cols-4" : cards === 3 && "lg:grid-cols-3")}>
        {Array.from({ length: cards }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
      {charts && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          <PanelSkeleton chart className="lg:col-span-2" />
          <PanelSkeleton rows={5} />
        </div>
      )}
    </Busy>
  );
}

/** Ro'yxat sahifasi: sarlavha + qidiruv + jadval */
export function PageSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div>
      <HeaderSkeleton />
      <ToolbarSkeleton />
      <TableSkeleton rows={rows} cols={cols} />
    </div>
  );
}

/** Kartochka (ichki sahifa): sarlavha + ma'lumot maydonlari + yon panel */
export function DetailSkeleton() {
  return (
    <Busy>
      <HeaderSkeleton actions={2} />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <div className="panel p-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="space-y-2">
                  <Bone className="h-3 w-20" />
                  <Bone className={cn("h-4", WIDTHS[i % WIDTHS.length])} />
                </div>
              ))}
            </div>
          </div>
          <TableSkeleton rows={4} cols={4} />
        </div>
        <PanelSkeleton rows={5} />
      </div>
    </Busy>
  );
}

/** Yuqori panel (Topbar) o'rnida - bir xil balandlik, non yo'li darhol ko'rinadi */
export function TopbarSkeleton() {
  return (
    <header className="sticky top-0 z-20 h-16 md:h-[68px] flex items-center gap-2.5 bg-panel/95 backdrop-blur-md border-b border-border pl-[64px] pr-3 md:px-6 print:hidden">
      <div className="flex-1 min-w-0">
        <Breadcrumbs />
      </div>
      <Bone className="hidden sm:block w-[42px] h-[42px] rounded-xl" />
      <Bone className="w-[42px] h-[42px] rounded-xl" />
      <Bone className="w-[42px] h-[42px] rounded-xl" />
    </header>
  );
}
