import { CardSkeleton, HeaderSkeleton, TableSkeleton, ToolbarSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={3} />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        {Array.from({ length: 3 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
      <ToolbarSkeleton />
      <TableSkeleton rows={6} cols={5} />
    </div>
  );
}
