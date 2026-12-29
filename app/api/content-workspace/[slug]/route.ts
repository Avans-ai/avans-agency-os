import { checkProductionTasks } from "../../../../lib/content-workspace/production-guard";
import {operationalRole,teamKey} from "../../../../lib/content-workspace/production-team";
import {roleIn} from "../../../../lib/auth/authorize";
import { isExampleSlug } from "../../../../lib/content-workspace/axis-example";
import { previewWorkspace } from "../../../../lib/content-workspace/axis-preview";
import {requiresClaude,verifyDeliveries} from "../../../../lib/content-workspace/review";
import { editorialContext } from "../../../../lib/client-profile/editorial";
import {
  readProfile,
  saveProfile,
} from "../../../../lib/client-profile/access";
import {
  changeProfile,
  profileLimit,
} from "../../../../lib/client-profile/model";
import {
  productionAssistantAllowed,
  pilotAllowed,
  draftAllowed,
  remaining,
} from "../../../../lib/client-profile/strategy";
import { NextResponse } from "next/server";
import { isSameOrigin, requireApiAuth } from "../../../../lib/auth/session";
import { createSupabaseAdminClient } from "../../../../lib/supabase/admin";
import { getAccount, getState, readEditorial } from "../../../../lib/content-workspace/access";
import {
  changeDocument,
  documentLimit,
  piecesKey,
  records,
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
  if(isExampleSlug(slug))return previewWorkspace(req,auth.ctx,slug);
  const account = await getAccount(auth.ctx, slug);
  if (!account) return json({ error: "UNAVAILABLE" }, 403);
  if (req.method === "GET") {
    const [current, profile] = await Promise.all([
      account.contentActive
        ? getState(account.id, account.org)
        : { revision: 0, document: {} as Record<string,unknown> },
      account.manage ? readProfile(account).catch(() => null) : null,
    ]);
    const role=operationalRole(account.role,auth.ctx.userId,current.document[teamKey]);
    const profileAi = !!profile && pilotAllowed(auth.ctx, account);
    const draftAi = draftAllowed(auth.ctx,account) && (!account.manage ||
      (!!profile && profile.document["service-modules"]?.modules.contenidos?.active!==false));
    const productionAi=productionAssistantAllowed(auth.ctx,account)&&(!account.manage||!!profile&&profile.document["service-modules"]?.modules.contenidos?.active!==false);
    const attempts = profileAi || draftAi || productionAi
      ? await remaining(createSupabaseAdminClient(), account.org)
          .then((r) => r.slots.length)
          .catch(() => 0)
      : 0;
    return json({
      ...current,
      editorial: account.manage?undefined:(await readEditorial(account))?.plan,
      profileAi,
      productionAi,
      productionRole:role,
      canAssign:roleIn(auth.ctx,account.org)==="admin",
      axisAi: draftAi && account.manage && ["pm","admin"].includes(account.role),
      draftAi:productionAi&&["content","admin"].includes(role),
      attempts,
      contentActive: account.contentActive,
      editable: account.edit && account.contentActive,
      manage: account.manage,
      profile: profile
        ? { revision: profile.revision, document: profile.document }
        : null,
    });
  }
  if (!isSameOrigin(req) || (!account.edit && !account.manage))
    return json({ error: "FORBIDDEN" }, 403);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json({ error: "JSON_REQUIRED" }, 415);
  if (
    Number(req.headers.get("content-length")) >
    Math.max(documentLimit, profileLimit)
  )
    return json({ error: "TOO_LARGE" }, 413);
  const raw = await req.text();
  if (Buffer.byteLength(raw) > Math.max(documentLimit, profileLimit))
    return json({ error: "TOO_LARGE" }, 413);
  const input = await Promise.resolve()
    .then(() => JSON.parse(raw))
    .catch(() => null);
  if (input?.scope === "profile") {
    if (!account.manage) return json({ error: "FORBIDDEN" }, 403);
    if (
      Object.hasOwn(input.changes ?? {}, "service-modules") &&
      !["admin", "pm"].includes(account.role)
    )
      return json({ error: "FORBIDDEN" }, 403);
    const profile = await readProfile(account);
    if (input.revision !== profile.revision)
      return json({ error: "CONFLICT" }, 409);
    let next;
    try {
      next = changeProfile(
        profile.document,
        input.changes,
        slug,
        auth.ctx.name || auth.ctx.email,
      );
    } catch {
      return json({ error: "INVALID_CHANGE" }, 422);
    }
    const revision = await saveProfile(account, profile, next, auth.ctx.userId);
    return revision ? json({ revision }) : json({ error: "CONFLICT" }, 409);
  }
  if (!account.edit || !account.contentActive)
    return json({ error: "FORBIDDEN" }, 403);
  if(account.manage&&(await readProfile(account)).document["service-modules"]?.modules.contenidos?.active===false)
    return json({error:"INACTIVE"},403);
  const current = await getState(account.id, account.org);
  if (input?.revision !== current.revision)
    return json({ error: "CONFLICT" }, 409);
  if(!account.manage && ["content-guidelines:v2","service-guidelines:contenidos","module:contenidos:ejes"].some(k=>Object.hasOwn(input.changes??{},k)))
    return json({error:"FORBIDDEN"},403);
  const editorial =
    Object.hasOwn(input.changes ?? {}, "module:contenidos:piezas")
      ? account.manage ? editorialContext(
          (await readProfile(account)).document["knowledge:v1"],
          account.slug,
        ) : await readEditorial(account)
      : undefined;
  let document;
  try {
    document = changeDocument(
      current.document,
      input,
      slug,
      account.role as ContentRole,
      auth.ctx.name || auth.ctx.email,
      editorial,
      operationalRole(account.role,auth.ctx.userId,current.document[teamKey]) as ContentRole,
    ).document;
    if(Object.hasOwn(input.changes,"workflow")||Object.hasOwn(input.changes,piecesKey)){
      checkProductionTasks(records(document,piecesKey),current.document.workflow,document.workflow);
    }
  } catch {
    return json({ error: "INVALID_CHANGE" }, 422);
  }
  const db = createSupabaseAdminClient();
  if(requiresClaude(auth.ctx,account,process.env.AVANS_CONTENT_REVIEW_SCOPE)&&Object.hasOwn(input.changes,"module:contenidos:piezas")){
    try{
      await verifyDeliveries(current.document,document,async(id,piece,revision)=>{
        const {data,error}=await db.from("content_ai_runs").select("result")
        .eq("id",id).eq("action","audit").eq("provider","anthropic").eq("status","ok")
        .eq("organization_id",account.org).eq("client_id",account.id).eq("content_key",piece)
        .eq("guidelines_revision",revision).maybeSingle();
        return error?null:data?.result??null;
      });
    }catch{return json({error:"AUDIT_REQUIRED"},422);}
  }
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
    : db.from("content_workspaces").insert({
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
