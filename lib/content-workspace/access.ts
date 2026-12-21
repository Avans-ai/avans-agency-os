import "server-only";
import type { KnowledgeItem } from "../../app/v2/os/knowledge/types";
import {emptyGlossary,type BrandGlossary} from "../../app/v2/os/knowledge/profile-model";
import {editorialPlan} from "../../app/v2/os/modules/editorial-plan";
import { identifyAca } from "../client-profile/pilot-scope";
import { createSupabaseAdminClient } from "../supabase/admin";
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
  const accounts = (data || []).flatMap((row) => {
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
  // Sólo para personal sin acceso al perfil. Se consulta exclusivamente el
  // indicador de Contenidos de las cuentas ya autorizadas. No se lee la ficha.
  const inactive = new Set<string>();
  const scoped = accounts.filter((a) => !a.manage);
  for (let i = 0; i < scoped.length; i += 50) {
    const batch = scoped.slice(i, i + 50);
    const { data: flags, error } = await createSupabaseAdminClient()
      .from("client_discoveries")
      .select(
        'organization_id,client_id,active:payload->workspaceV1->"service-modules"->modules->contenidos->active',
      )
      .in(
        "client_id",
        batch.map((a) => a.id),
      );
    if (error) throw Error("CONTRACT");
    for (const row of flags ?? [])
      if (row.active === false)
        inactive.add(row.organization_id + "/" + row.client_id);
  }
  return accounts.map((a) => ({
    ...a,
    contentActive: !inactive.has(a.org + "/" + a.id),
  }));
}
export async function getAccount(ctx: AuthContext, slug: string) {
  const accounts = await workspaceAccounts(ctx);
  const choices = accounts.filter((x) => x.slug === slug);
  if (choices.length !== 1) return null;
  const current = choices[0];
  return { ...current, acaPilot: identifyAca(accounts, current) };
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

// Solo tras getAccount. Se leen las ramas editoriales con ambos filtros de
// pertenencia. Al navegador llega exclusivamente la proyección validada.
export async function readEditorial(account:NonNullable<Awaited<ReturnType<typeof getAccount>>>) {
 if(!account.contentActive)return undefined;
 const root='payload->workspaceV1->"knowledge:v1"';
 const {data,error}=await createSupabaseAdminClient().from("client_discoveries")
 .select(["clientSlug:"+root+"->clientSlug","strategy:"+root+"->plan->modules->estrategia","contents:"+root+"->plan->modules->contenidos","brandGlossary:"+root+"->brandGlossary"].join(","))
 .eq("client_id",account.id).eq("organization_id",account.org).maybeSingle();
 if(error)throw Error("EDITORIAL");
 const row=data as unknown as {clientSlug:string;strategy:KnowledgeItem[];contents:KnowledgeItem[];brandGlossary:BrandGlossary}|null;
 if(!row?.clientSlug)return undefined;
 if(row.clientSlug!==account.slug)throw Error("SCOPE");
 const plan=editorialPlan({clientSlug:row.clientSlug,plan:{modules:{estrategia:row.strategy,contenidos:row.contents}},brandGlossary:row.brandGlossary},account.slug);
 return {plan,documents:[],glossary:{...emptyGlossary(),...plan.glossary},writingRules:plan.values.writingRules||"",donts:plan.rules.filter(r=>r.type==="Nunca").map(r=>({text:r.rule,examples:r.examples}))};
}
