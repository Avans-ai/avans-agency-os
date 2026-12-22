import { NextResponse } from "next/server";
import { isSameOrigin,requireApiAuth } from "../../../../../lib/auth/session";
import { readProfile } from "../../../../../lib/client-profile/access";
import { draftAllowed,remaining,model,limitedProvider } from "../../../../../lib/client-profile/strategy";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import { getAccount } from "../../../../../lib/content-workspace/access";
import { exampleSlug } from "../../../../../lib/content-workspace/axis-example";
import { previewState,previewAccount,hasAxes,storePreview,atPM } from "../../../../../lib/content-workspace/axis-preview";
import { axisRequest, axisPrompt,axisDrafts } from "../../../../../lib/content-workspace/axis-proposals";
import { axisSources,resolveAxisRefs } from "../../../../v2/os/knowledge/axis-sources";
import { savePlanItem } from "../../../../v2/os/knowledge/mutations";

export const maxDuration=60;
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(message:string,status:number,left?:number)=>json({message,remaining:left},status);

export async function POST(req:Request,{params}:{params:Promise<{slug:string}>}){
  if(!isSameOrigin(req))return fail("Origen no permitido.",403);
  const auth=await requireApiAuth();
  if(!auth.ok)return auth.response;
  if(!auth.ctx)return fail("Ingresá con tu usuario.",401);
  if(!req.headers.get("content-type")?.startsWith("application/json")||Number(req.headers.get("content-length"))>8000)return fail("Solicitud inválida.",400);
  const raw=await req.text();
  if(Buffer.byteLength(raw)>8000)return fail("Solicitud demasiado grande.",413);
  let body:unknown;
  try{body=JSON.parse(raw);}catch{return fail("Solicitud inválida.",400);}
  const checked=axisRequest.safeParse(body);
  if(!checked.success)return fail("Elegí de una a doce fuentes para los ejes.",400);
  const {slug}=await params;
  const example=slug===exampleSlug;
  let left:number|undefined;
  try{
    const user=auth.ctx;
    const account=example?await previewAccount(user):await getAccount(user,slug);
    if(!account?.manage||!account.edit||!account.contentActive||!["admin","pm"].includes(account.role)||
      (!example&&!draftAllowed(user,account)))return fail("No tenés permiso para proponer ejes en esta cuenta.",403);
    const snapshot=example?await previewState(account.org,slug):null;
    if(snapshot&&(hasAxes(snapshot.state)||atPM(snapshot.state)))return fail("El ejemplo ya tiene propuestas. Actualizá la página para verlas.",409);
    const exercise=snapshot?.state;
    const profile=exercise?null:await readProfile(account);
    if(profile?.document["service-modules"]?.modules.contenidos?.active===false)return fail("Contenidos está inactivo.",403);
    const k=exercise?.knowledge??profile?.document["knowledge:v1"];
    if(!k||k.clientSlug!==slug||k.revision!==checked.data.revision)return fail("La ficha cambió. Actualizá antes de generar.",409);
    let sources;
    try{sources=resolveAxisRefs(axisSources(k,slug),checked.data.sources);}
    catch{return fail("Las fuentes ya no coinciden con la ficha. Actualizá para revisarlas.",409);}
    const prompt=axisPrompt(sources);
    const provider=limitedProvider(process.env,fetch,1600);
    const db=createSupabaseAdminClient();
    const quota=await remaining(db,account.org);
    const id=quota.slots[0];
    if(!id||quota.busy)return fail(quota.busy?"Hay otra generación en curso.":"Se agotó el cupo compartido de pruebas.",429,quota.slots.length);
    const tag=example?"avans_preview_axes_generation_v1":"avans_aca_axes_v1";
    const {error}=await db.from("agent_runs").insert({id,organization_id:account.org,entity_type:tag,status:"running",model,input:{sources:sources.length}});
    if(error)return fail("No se pudo reservar el análisis. Actualizá para verificar el cupo.",error.code==="23505"?409:503);
    left=quota.slots.length-1;
    const update=(fields:Record<string,unknown>)=>db.from("agent_runs").update(fields).eq("id",id)
      .eq("organization_id",account.org).eq("entity_type",tag).eq("status","running");
    try{
      const {data,usage}=await provider.generateStructured({...prompt,signal:AbortSignal.timeout(45000)});
      const ctx={at:new Date().toISOString(),actor:user.name||user.email};
      const items=axisDrafts(data,sources,k.plan.modules.contenidos??[],ctx);
      if(exercise&&snapshot){
        const next=items.reduce((state,item)=>savePlanItem(state,item,"contenidos",["contenidos"],ctx),k);
        const knowledge={...next,revision:k.revision+1,updatedAt:ctx.at,updatedBy:ctx.actor};
        // Una edición concurrente del boceto no debe perderse al incorporar los ejes.
        const current=await previewState(account.org,slug);
        if(current.state.knowledge.revision!==k.revision||hasAxes(current.state)||atPM(current.state)||
          !await storePreview(account.org,current,{...current.state,version:current.state.version+1,knowledge}))throw Error("CONFLICT");
      }
      const complete=await update({status:"succeeded",output:{count:items.length},
        prompt_tokens:usage?.inputTokens??null,completion_tokens:usage?.outputTokens??null}).select("id").maybeSingle();
      if(complete.error||!complete.data)throw Error("STORE");
      return json({items,example,remaining:left});
    }catch(err){
      await update({status:"failed"});
      if(err instanceof Error&&err.message==="REPEATED")return fail("Los ejes sugeridos ya están en el plan.",422,left);
      throw err;
    }
  }catch{return fail("No se pudo generar una propuesta verificable. Revisá el plan y el cupo antes de intentar otra vez.",503,left);}
}
