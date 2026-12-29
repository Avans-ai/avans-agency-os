import {operationalRole,teamKey} from "../../../../../../lib/content-workspace/production-team";
import { NextResponse } from "next/server";
import { isSameOrigin,requireApiAuth } from "../../../../../../lib/auth/session";
import { getAccount,getState,readEditorial } from "../../../../../../lib/content-workspace/access";
import { readProfile } from "../../../../../../lib/client-profile/access";
import { productionAssistantAllowed,remaining,model,limitedProvider } from "../../../../../../lib/client-profile/strategy";
import { createSupabaseAdminClient } from "../../../../../../lib/supabase/admin";
import { ideaContext,ideaPrompt,ideaProposal,requestIdea,verifiedIdea } from "../../../../../../lib/content-workspace/idea-plan";

const headers={"Cache-Control":"private, no-store"};
const fail=(status:number,message:string)=>NextResponse.json({message},{status,headers});
export async function POST(req:Request,{params}:{params:Promise<{slug:string}>}){
  if(!isSameOrigin(req))return fail(403,"Origen no permitido.");
  const auth=await requireApiAuth();
  if(!auth.ok)return auth.response;
  if(!auth.ctx)return fail(401,"Ingresá con tu cuenta.");
  if(!req.headers.get("content-type")?.startsWith("application/json")||Number(req.headers.get("content-length"))>18000)return fail(400,"Pedido inválido.");
  try{
    const raw=await req.text();
    if(Buffer.byteLength(raw)>18000)return fail(413,"Texto demasiado largo.");
    const request=requestIdea.safeParse(JSON.parse(raw));
    if(!request.success)return fail(400,"Revisá el texto de la idea.");
    const {slug}=await params;
    const account=await getAccount(auth.ctx,slug);
    if(!account?.edit||!account.contentActive||!productionAssistantAllowed(auth.ctx,account))return fail(403,"Esta cuenta no está habilitada para la prueba con Claude.");
    const current=await getState(account.id,account.org);
    if(!["admin","content"].includes(operationalRole(account.role,auth.ctx.userId,current.document[teamKey])))return fail(403,"El CM prepara el borrador.");
    const input=request.data;
    if(current.revision!==input.revision)return fail(409,"La cuenta cambió. Actualizá antes de generar.");
    try{verifiedIdea(current.document,slug,input);}catch{return fail(409,"Esta idea cambió o ya está planificada.");}
    const profile=account.manage?await readProfile(account):null;
    if(profile?.document["service-modules"]?.modules.contenidos?.active===false)return fail(403,"Contenidos está inactivo.");
    const plan=input.guidelines?(await readEditorial(account))?.plan:undefined;
    const context=ideaContext(current.document,slug,plan,input.guidelines);
    const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Argentina/Buenos_Aires"}).format(new Date());
    const prompt=ideaPrompt(input.text,context,today);
    const db=createSupabaseAdminClient();
    const provider=limitedProvider(process.env,fetch,1600);
    const quota=await remaining(db,account.org);
    const id=quota.slots[0];
    if(!id||quota.busy)return fail(429,quota.busy?"Hay otra generación en curso.":"Se agotó el cupo de prueba. Podés planificar a mano.");
    const {error}=await db.from("agent_runs").insert({id,organization_id:account.org,entity_type:"avans_aca_idea_v1",status:"running",model,input:{guidelines:input.guidelines}});
    if(error)return fail(error.code==="23505"?409:503,"No se pudo reservar una prueba.");
    let status="failed";
    try{
      const {data}=await provider.generateStructured({...prompt,signal:AbortSignal.timeout(45000)});
      const proposal=ideaProposal(data,context,today,model);
      status="succeeded";
      return NextResponse.json({proposal,remaining:quota.slots.length-1},{headers});
    }finally{
      await db.from("agent_runs").update({status}).eq("id",id).eq("organization_id",account.org).eq("status","running");
    }
  }catch{return fail(503,"No se pudo preparar una propuesta válida. La idea sigue guardada.");}
}
