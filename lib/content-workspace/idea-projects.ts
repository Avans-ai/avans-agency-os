import "server-only";
import { createSupabaseServerClient } from "../supabase/server";
import type { IdeaDestination, IdeaProject } from "./attention";

type Account = { org: string; id: string };

// El listado y la confirmación usan la misma sesión y el mismo alcance.
// No incorporar proyectos de otros servicios al banco de Contenidos.
export async function ideaProjects(accounts: Account[], projectId?: string) {
  const byClient = new Map<string, IdeaProject[]>();
  if (!accounts.length) return byClient;
  const db = await createSupabaseServerClient();
  for (let start = 0; start < accounts.length; start += 50) {
    const batch = accounts.slice(start, start + 50);
    let query = db.from("projects")
      .select("id,organization_id,client_id,name")
      .in("client_id", batch.map(a => a.id))
      .is("archived_at", null)
      .eq("status", "activo")
      .or("service_id.is.null,service_id.eq.contenidos");
    if (projectId) query = query.eq("id", projectId);
    const { data, error } = await query.order("name");
    if (error) throw Error("PROJECTS");
    for (const row of data ?? []) {
      if (!batch.some(a => a.id === row.client_id && a.org === row.organization_id)) continue;
      if (typeof row.name !== "string" || !row.name.trim()) continue;
      const items = byClient.get(row.client_id) ?? [];
      items.push({ id: row.id, name: row.name.trim().slice(0, 180) });
      byClient.set(row.client_id, items);
    }
  }
  return byClient;
}

export async function withProjects(clients: IdeaDestination[], accounts: Account[]) {
  const allowed = new Set(clients.map(c => c.id));
  const projects = await ideaProjects(accounts.filter(a => allowed.has(a.id)));
  return clients.flatMap(client => [
    client,
    ...(projects.get(client.id) ?? []).map(project => ({ ...client, project })),
  ]);
}
