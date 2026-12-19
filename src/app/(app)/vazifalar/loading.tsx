import { Bone, HeaderSkeleton, TableSkeleton, ToolbarSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton />
      <div className="grid grid-cols-3 gap-3 mb-4">
        <Bone className="h-16 rounded-2xl" />
        <Bone className="h-16 rounded-2xl" />
        <Bone className="h-16 rounded-2xl" />
      </div>
      <ToolbarSkeleton />
      <TableSkeleton rows={7} cols={4} />
    </div>
  );
}
