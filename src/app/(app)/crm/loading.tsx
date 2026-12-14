import { Bone, HeaderSkeleton, ToolbarSkeleton } from "@/components/skeletons";

// CRM: sarlavha + qidiruv + voronka ustunlari
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Yuklanmoqda</span>
      <HeaderSkeleton />
      <ToolbarSkeleton />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 5 }, (_, c) => (
          <div key={c} className="min-w-[250px] flex-1 rounded-2xl border border-border bg-panel overflow-hidden">
            <div className="px-4 py-3 border-b border-border">
              <Bone className="h-4 w-28" />
            </div>
            <div className="p-3 space-y-2 bg-panel-2">
              {Array.from({ length: 3 }, (_, i) => (
                <Bone key={i} className="h-20 rounded-xl" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
