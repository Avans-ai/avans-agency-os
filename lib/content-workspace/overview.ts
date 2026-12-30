import {operationalRole} from "./production-team";
import type {ProductionEntry} from "../../app/v2/os/modules/production";
import "server-only";
import { workspaceAccounts } from "./access";
import { createSupabaseServerClient } from "../supabase/server";
import type { AuthContext } from "../auth/authorize";
import type { OsTask } from "../../app/v2/os/os-data";

export async function accountOverview(ctx: AuthContext) {
  const db = await createSupabaseServerClient();
  const accounts = await workspaceAccounts(ctx);
  const teams=new Map<string,unknown>();
  const alerts=new Map<string,ProductionEntry[]>();
  const rows = new Map<string, OsTask[]>();
  for (let i = 0; i < accounts.length; i += 50) {
    const batch = accounts.slice(i, i + 50);
    const { data, error } = await db
      .from("content_workspaces")
      .select('organization_id,client_id,tasks:document->workflow->tasks,production:document->"production-index:v1",team:document->"production-team:v1"')
      .in(
        "client_id",
        batch.map((a) => a.id),
      );
    if (error) throw Error("TASKS");
    for (const row of data) {
      teams.set(row.organization_id+"/"+row.client_id,row.team);
      if(Array.isArray(row.production))alerts.set(row.organization_id+"/"+row.client_id,row.production as unknown as ProductionEntry[]);
      if (Array.isArray(row.tasks))
        rows.set(
          row.organization_id + "/" + row.client_id,
          row.tasks as unknown as OsTask[],
        );
    }
  }
  const managers = accounts.filter((a) => a.manage);
  for (let i = 0; i < managers.length; i += 50) {
    const batch = managers.slice(i, i + 50);
    const { data, error } = await db
      .from("client_discoveries")
      .select(
        'organization_id,client_id,settings:payload->workspaceV1->"service-modules"->modules,private_tasks:payload->workspaceV1->"service-tasks"',
      )
      .in(
        "client_id",
        batch.map((a) => a.id),
      );
    if (error) throw Error("SERVICE_TASKS");
    for (const row of data ?? []) {
      const account = batch.find(
        (a) => a.org === row.organization_id && a.id === row.client_id,
      );
      if (!account) continue;
      const key = account.org + "/" + account.id;
      const active = row.settings as unknown as Record<
        string,
        { active: boolean }
      > | null;
      account.contentActive = active?.contenidos?.active !== false;
      const extra = Array.isArray(row.private_tasks)
        ? (row.private_tasks as unknown as OsTask[])
        : [];
      rows.set(key, [
        ...(account.contentActive ? (rows.get(key) ?? []) : []),
        ...extra.filter(
          (t) =>
            t?.serviceId &&
            t.serviceId !== "contenidos" &&
            active?.[t.serviceId]?.active,
        ),
      ]);
    }
  }
  return accounts.map((a) => ({
    ...a,
    acting:operationalRole(a.role,ctx.userId,teams.get(a.org+"/"+a.id)),
    production:a.contentActive?alerts.get(a.org+"/"+a.id):undefined,
    tasks:
      !a.manage && !a.contentActive
        ? []
        : (rows.get(a.org + "/" + a.id) ?? []).filter(
            (t) =>
              t?.clientSlug === a.slug && t.status !== "Hecho" && !t.archivedAt,
          ),
  }));
}
