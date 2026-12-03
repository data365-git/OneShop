import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { addComment, taskCommentBody } from "@/lib/tasks";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("tasks.write");
    const { id } = await params;
    const { text } = taskCommentBody.parse(await req.json());
    return jsonOk({ event: await addComment(id, text, session) });
  } catch (e) {
    return handleError(e);
  }
}
