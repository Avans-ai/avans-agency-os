import { NextResponse } from "next/server";
import { isSameOrigin, requireApiAuth } from "../../../../../lib/auth/session";
import { roleIn } from "../../../../../lib/auth/authorize";
import { interfaceRoleFor, isMemberRole } from "../../../../../lib/auth/roles";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import { readProfile } from "../../../../../lib/client-profile/access";
import { getAccount, getState } from "../../../../../lib/content-workspace/access";
import {
  jobRole,
  operationalRole,
  roleChange,
  teamKey,
  updateTeam,
} from "../../../../../lib/content-workspace/production-team";
import { documentLimit } from "../../../../../lib/content-workspace/model";

const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const denied = () => reply({ error: "FORBIDDEN" }, 403);
async function roster(org: string, id: string) {
  const db = await createSupabaseServerClient();
  const { data: assignments, error } = await db
    .from("client_assignments")
    .select("user_id")
    .eq("organization_id", org)
    .eq("client_id", id)
    .eq("active", true)
    .eq("can_edit", true)
    .or("service_id.is.null,service_id.eq.contenidos");
  if (error) throw Error("ASSIGNMENTS");
  const ids = Array.from(new Set(assignments.map((r) => r.user_id).filter(Boolean)));
  if (!ids.length) return [];
  const { data: members, error: access } = await db
    .from("organization_members")
    .select("user_id,role")
    .eq("organization_id", org)
    .in("user_id", ids)
    .in("role", ["project_manager", "content_manager", "designer"]);
  if (access) throw Error("MEMBERS");
  const eligible = members.flatMap((m) => {
    if (!ids.includes(m.user_id) || !isMemberRole(m.role)) return [];
    const found = jobRole.safeParse(interfaceRoleFor(m.role));
    return found.success ? [{ id: String(m.user_id), base: found.data }] : [];
  });
  if (!eligible.length) return [];
  const { data: names, error: unavailable } = await db
    .from("profiles")
    .select("id,full_name")
    .in(
      "id",
      eligible.map((m) => m.id),
    );
  if (unavailable) throw Error("NAMES");
  return eligible.map((m) => ({
    ...m,
    name: String(names.find((n) => n.id === m.id)?.full_name || "Integrante · " + m.id.slice(0, 8)),
  }));
}
async function team(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  if (!auth.ctx || (req.method !== "GET" && !isSameOrigin(req))) return denied();
  const { slug } = await params;
  const account = await getAccount(auth.ctx, slug);
  if (!account?.edit || !account.contentActive || roleIn(auth.ctx, account.org) !== "admin") return denied();
  if ((await readProfile(account)).document["service-modules"]?.modules.contenidos?.active === false)
    return denied();
  const { id, org } = account;
  const [{ document, revision }, members] = await Promise.all([getState(id, org), roster(org, id)]);
  const current = document[teamKey];
  if (req.method === "GET")
    return reply({
      revision,
      members: members.map((m) => ({ ...m, role: operationalRole(m.base, m.id, current) })),
    });
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length")) > 1200
  )
    return reply({}, 400);
  const text = await req.text();
  if (Buffer.byteLength(text) > 1200) return reply({}, 413);
  const parsed = roleChange.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(text))
      .catch(() => null),
  );
  if (!parsed.success) return reply({}, 400);
  const input = parsed.data;
  if (revision !== input.revision) return reply({}, 409);
  const member = members.find((m) => m.id === input.user);
  if (!member || member.id === auth.ctx.userId) return denied();
  const next = { ...document, [teamKey]: updateTeam(current, member, input.role, auth.ctx.userId) };
  if (Buffer.byteLength(JSON.stringify(next)) > documentLimit) return reply({}, 413);
  const patch = { document: next, revision: revision + 1, updated_by: auth.ctx.userId };
  const table = createSupabaseAdminClient().from("content_workspaces");
  const write = revision
    ? table.update(patch).eq("client_id", id).eq("organization_id", org).eq("revision", revision)
    : table.insert({ ...patch, client_id: id, organization_id: org });
  const { data, error } = await write.select("revision").maybeSingle();
  if (error && error.code !== "23505") throw Error("SAVE");
  return data ? reply({ revision: data.revision }) : reply({}, 409);
}
export const GET = (r: Request, c: Parameters<typeof team>[1]) => team(r, c).catch(() => reply({}, 503));
export const PUT = GET;
