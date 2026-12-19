import { Bone, CardSkeleton, HeaderSkeleton, PanelSkeleton, TableSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={2} />
      <div className="mb-4 flex gap-2">
        <Bone className="h-9 w-20 rounded-xl" />
        <Bone className="h-9 w-20 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        {Array.from({ length: 4 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
      <PanelSkeleton chart className="mb-4" />
      <TableSkeleton rows={6} cols={6} />
    </div>
  );
}
