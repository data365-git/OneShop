import { Bone, HeaderSkeleton, ToolbarSkeleton } from "@/components/skeletons";

// Buyurtmalar: sarlavha + tablar + qidiruv + kanban ustunlari
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Yuklanmoqda</span>
      <HeaderSkeleton />
      <div className="flex gap-1 mb-3">
        <Bone className="h-9 w-20 rounded-lg" />
        <Bone className="h-9 w-16 rounded-lg" />
        <Bone className="h-9 w-20 rounded-lg" />
      </div>
      <ToolbarSkeleton />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 4 }, (_, c) => (
          <div key={c} className="min-w-[260px] flex-1 rounded-2xl border border-border bg-panel overflow-hidden">
            <div className="px-4 py-3 border-b border-border space-y-2">
              <Bone className="h-4 w-32" />
              <Bone className="h-3 w-24" />
            </div>
            <div className="p-3 space-y-2.5 bg-panel-2">
              {Array.from({ length: 3 }, (_, i) => (
                <Bone key={i} className="h-24 rounded-xl" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
