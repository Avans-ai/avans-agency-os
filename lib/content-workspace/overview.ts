import "server-only";
import { workspaceAccounts } from "./access";
import { createSupabaseServerClient } from "../supabase/server";
import type { AuthContext } from "../auth/authorize";
import type { OsTask } from "../../app/v2/os/os-data";

export async function accountOverview(ctx: AuthContext) {
  const db = await createSupabaseServerClient();
  const accounts = await workspaceAccounts(ctx);
  const rows = new Map<string, OsTask[]>();
  for (let i = 0; i < accounts.length; i += 50) {
    const batch = accounts.slice(i, i + 50);
    const { data, error } = await db
      .from("content_workspaces")
      .select("organization_id,client_id,tasks:document->workflow->tasks")
      .in(
        "client_id",
        batch.map((a) => a.id),
      );
    if (error) throw Error("TASKS");
    for (const row of data)
      if (Array.isArray(row.tasks))
        rows.set(
          row.organization_id + "/" + row.client_id,
          row.tasks as unknown as OsTask[],
        );
  }
  return accounts.map((a) => ({
    ...a,
    tasks: (rows.get(a.org + "/" + a.id) ?? []).filter(
      (t) => t?.clientSlug === a.slug && t.status !== "Hecho" && !t.archivedAt,
    ),
  }));
}
