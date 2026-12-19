import { Bone, HeaderSkeleton, TableSkeleton, ToolbarSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton />
      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-4">
        <div className="panel p-2 flex lg:flex-col gap-2 self-start" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <Bone key={i} className="h-9 w-28 lg:w-full rounded-xl shrink-0" />
          ))}
        </div>
        <div className="min-w-0">
          <ToolbarSkeleton />
          <TableSkeleton rows={8} cols={5} />
        </div>
      </div>
    </div>
  );
}
