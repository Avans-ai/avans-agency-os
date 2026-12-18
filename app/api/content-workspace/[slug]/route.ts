import { NextResponse } from "next/server";
import { isSameOrigin, requireApiAuth } from "../../../../lib/auth/session";
import { createSupabaseAdminClient } from "../../../../lib/supabase/admin";
import { getAccount, getState } from "../../../../lib/content-workspace/access";
import {
  changeDocument,
  documentLimit,
} from "../../../../lib/content-workspace/model";
import type { ContentRole } from "../../../v2/os/modules/content-workflow";

type Route = { params: Promise<{ slug: string }> };
function json(value: unknown, status = 200) {
  return NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
async function workspace(req: Request, { params }: Route) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  if (!auth.ctx) return json({ error: "SESSION_REQUIRED" }, 401);
  const { slug } = await params;
  const account = await getAccount(auth.ctx, slug);
  if (!account) return json({ error: "UNAVAILABLE" }, 403);
  const current = await getState(account.id, account.org);
  if (req.method === "GET") return json({ ...current, editable: account.edit });
  if (!isSameOrigin(req) || !account.edit)
    return json({ error: "FORBIDDEN" }, 403);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json({ error: "JSON_REQUIRED" }, 415);
  if (Number(req.headers.get("content-length")) > documentLimit)
    return json({ error: "TOO_LARGE" }, 413);
  const raw = await req.text();
  if (Buffer.byteLength(raw) > documentLimit)
    return json({ error: "TOO_LARGE" }, 413);
  const input = await Promise.resolve()
    .then(() => JSON.parse(raw))
    .catch(() => null);
  if (input?.revision !== current.revision)
    return json({ error: "CONFLICT" }, 409);
  let document;
  try {
    document = changeDocument(
      current.document,
      input,
      slug,
      account.role as ContentRole,
      auth.ctx.name || auth.ctx.email,
    ).document;
  } catch {
    return json({ error: "INVALID_CHANGE" }, 422);
  }
  const db = createSupabaseAdminClient();
  const patch = {
    revision: current.revision + 1,
    document,
    updated_by: auth.ctx.userId,
  };
  const mutation = current.revision
    ? db
        .from("content_workspaces")
        .update(patch)
        .eq("client_id", account.id)
        .eq("organization_id", account.org)
        .eq("revision", current.revision)
    : db
        .from("content_workspaces")
        .insert({
          ...patch,
          client_id: account.id,
          organization_id: account.org,
        });
  const { data, error } = await mutation.select("revision").maybeSingle();
  if (error && error.code !== "23505")
    return json({ error: "WRITE_FAILED" }, 503);
  return data
    ? json({ revision: data.revision })
    : json({ error: "CONFLICT" }, 409);
}
export const GET = (req: Request, context: Route) =>
  workspace(req, context).catch(() => json({ error: "UNAVAILABLE" }, 503));
export const PUT = GET;
