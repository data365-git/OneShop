import { Bone, HeaderSkeleton, PanelSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={0} />
      <Bone className="h-4 w-56 mb-3" />
      <div className="space-y-4">
        <PanelSkeleton rows={4} />
        <PanelSkeleton rows={3} />
      </div>
    </div>
  );
}
