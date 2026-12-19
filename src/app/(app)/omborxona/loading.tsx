import { CardSkeleton, HeaderSkeleton, TableSkeleton, ToolbarSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={2} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        {Array.from({ length: 4 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
      <ToolbarSkeleton />
      <TableSkeleton rows={8} cols={7} />
    </div>
  );
}
