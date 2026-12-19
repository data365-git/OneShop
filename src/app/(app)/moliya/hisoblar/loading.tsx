import { Bone, HeaderSkeleton, TableSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
        {Array.from({ length: 3 }, (_, i) => (
          <Bone key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <TableSkeleton rows={5} cols={5} />
    </div>
  );
}
