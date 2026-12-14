import { Bone, HeaderSkeleton, TableSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <Bone className="h-24 rounded-2xl" />
        <Bone className="h-24 rounded-2xl" />
      </div>
      <TableSkeleton rows={6} cols={6} />
    </div>
  );
}
