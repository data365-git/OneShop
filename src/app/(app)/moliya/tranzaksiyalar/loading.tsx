import { Bone, CardSkeleton, HeaderSkeleton, TableSkeleton, ToolbarSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={3} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        {Array.from({ length: 4 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Bone key={i} className="h-20 rounded-2xl" />
        ))}
      </div>
      <ToolbarSkeleton />
      <TableSkeleton rows={10} cols={7} />
    </div>
  );
}
