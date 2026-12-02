import { isSameOrigin, requireApiAuth } from "@/lib/auth/session";
import { createTaskInput, TaskApiError, updateTaskInput } from "@/lib/tasks/pilot-input";
import { addTask, changeTask, readTasks, taskScope } from "@/lib/tasks/pilot-store";

type RouteContext = { params: Promise<{ client: string }> };

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}

async function taskRequest(request: Request, context: RouteContext) {
  try {
    const auth = await requireApiAuth();
    if (!auth.ok) return auth.response;
    if (auth.mode !== "required") return json({ error: "AUTH_REQUIRED_FOR_TASKS" }, 403);
    const mutation = request.method !== "GET";
    if (mutation && !isSameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
    const { client } = await context.params;
    const scope = await taskScope(auth.ctx, client);
    if (!mutation) return json(await readTasks(scope));
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      return json({ error: "JSON_REQUIRED" }, 415);
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "INVALID_JSON" }, 400);
    }
    if (request.method === "PATCH") return json({ task: await changeTask(scope, updateTaskInput(body)) });
    const result = await addTask(scope, createTaskInput(body));
    return json({ task: result.task }, result.created ? 201 : 200);
  } catch (error) {
    if (error instanceof TaskApiError) return json({ error: error.code }, error.status);
    return json({ error: "TASK_STORAGE_UNAVAILABLE" }, 503);
  }
}

export { taskRequest as GET, taskRequest as POST, taskRequest as PATCH };
