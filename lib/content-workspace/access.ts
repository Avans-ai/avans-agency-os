import "server-only";
import {
  canManageClient,
  canReadService,
  canEditService,
  roleIn,
  type AuthContext,
} from "../auth/authorize";
import { isExternal, interfaceRoleFor } from "../auth/roles";
import { createSupabaseServerClient } from "../supabase/server";
import type { SharedDoc } from "./model";

export async function workspaceAccounts(ctx: AuthContext) {
  const db = await createSupabaseServerClient();
  const { data, error } = await db
    .from("clients")
    .select("id,organization_id,slug,name")
    .is("archived_at", null)
    .order("name");
  if (error) throw Error("CLIENTS");
  return (data || []).flatMap((row) => {
    const org = String(row.organization_id),
      id = String(row.id),
      slug = String(row.slug || "");
    const role = roleIn(ctx, org);
    if (
      !/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug) ||
      !role ||
      isExternal(role) ||
      !canReadService(ctx, org, id, "contenidos")
    )
      return [];
    const ui = interfaceRoleFor(role);
    const edit =
      ["admin", "pm", "content", "designer"].includes(ui) &&
      canEditService(ctx, org, id, "contenidos");
    return [
      {
        slug,
        id,
        org,
        name: String(row.name),
        role: ui,
        edit,
        manage: canManageClient(ctx, org, id),
      },
    ];
  });
}
export async function getAccount(ctx: AuthContext, slug: string) {
  const choices = (await workspaceAccounts(ctx)).filter((x) => x.slug === slug);
  return choices.length === 1 ? choices[0] : null;
}
export async function getState(id: string, org: string) {
  const db = await createSupabaseServerClient();
  const { data, error } = await db
    .from("content_workspaces")
    .select("revision,document")
    .eq("organization_id", org)
    .eq("client_id", id)
    .maybeSingle();
  if (error) throw Error("STORAGE");
  return {
    revision: Number(data?.revision || 0),
    document: (data?.document || {}) as SharedDoc,
  };
}
