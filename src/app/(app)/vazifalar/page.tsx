import { redirect } from "next/navigation";
import { getSession, hasPermission } from "@/lib/auth";
import { listTasks } from "@/lib/tasks";
import { tashkentToday } from "@/lib/finance-core";
import TasksPage from "@/components/tasks/tasks-page";

export const dynamic = "force-dynamic";

// Vazifalar: ro'yxat, doska, kalendar. `?task=<id>` - vazifa oynasi ochiq
export default async function VazifalarPage({ searchParams }: { searchParams: Promise<{ task?: string; mine?: string; overdue?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const sp = await searchParams;
  const initial = await listTasks(session);
  return (
    <TasksPage
      initial={initial}
      me={session.id}
      today={tashkentToday()}
      canWrite={hasPermission(session, "tasks.write")}
      initialTask={sp.task ?? null}
      initialFilters={{ mine: sp.mine === "1", overdue: sp.overdue === "1" }}
    />
  );
}
