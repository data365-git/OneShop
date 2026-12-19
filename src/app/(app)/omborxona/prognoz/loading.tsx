import { HeaderSkeleton, PanelSkeleton, ToolbarSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={0} />
      <ToolbarSkeleton />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <PanelSkeleton rows={6} />
        <PanelSkeleton rows={6} />
        <PanelSkeleton rows={4} />
        <PanelSkeleton rows={4} />
      </div>
    </div>
  );
}
