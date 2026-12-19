import { Bone, CardSkeleton, HeaderSkeleton, TableSkeleton, ToolbarSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={2} />
      <div className="mb-4 flex gap-2">
        <Bone className="h-9 w-24 rounded-xl" />
        <Bone className="h-9 w-24 rounded-xl" />
        <Bone className="h-9 w-36 rounded-xl" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        {Array.from({ length: 4 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
      <ToolbarSkeleton />
      <TableSkeleton rows={10} cols={8} />
    </div>
  );
}
