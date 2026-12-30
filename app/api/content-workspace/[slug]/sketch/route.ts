import {operationalRole,teamKey} from "../../../../../lib/content-workspace/production-team";
import {NextResponse} from "next/server";
import {isSameOrigin,requireApiAuth} from "../../../../../lib/auth/session";
import {createSupabaseAdminClient} from "../../../../../lib/supabase/admin";
import {getAccount,getState,readEditorial} from "../../../../../lib/content-workspace/access";
import {readProfile} from "../../../../../lib/client-profile/access";
import {productionAssistantAllowed,limitedProvider,model,remaining} from "../../../../../lib/client-profile/strategy";
import {isExampleSlug} from "../../../../../lib/content-workspace/axis-example";
import {previewAccount,previewState} from "../../../../../lib/content-workspace/axis-preview";
import {editorialPlan} from "../../../../v2/os/modules/editorial-plan";
import {sketchRequest,sketchPrompt,sketchResult} from "../../../../../lib/content-workspace/sketch";

export const maxDuration=60;
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(status:number,message:string,left?:number)=>json({message,remaining:left},status);
export async function POST(req:Request,{params}:{params:Promise<{slug:string}>}){
  if(!isSameOrigin(req))return fail(403,"Origen no permitido.");
  const auth=await requireApiAuth();
  if(!auth.ok)return auth.response;
  if(!auth.ctx)return fail(401,"Ingresá con tu usuario.");
  if(!req.headers.get("content-type")?.startsWith("application/json"))return fail(415,"Formato de pedido inválido.");
  if(Number(req.headers.get("content-length"))>42000)return fail(413,"El boceto es demasiado largo.");
  const raw=await req.text();
  if(Buffer.byteLength(raw)>42000)return fail(413,"El boceto es demasiado largo.");
  let body:unknown;
  try{body=JSON.parse(raw);}catch{return fail(400,"Pedido inválido.");}
  const parsed=sketchRequest.safeParse(body);
  if(!parsed.success)return fail(400,"Revisá los textos y el formato del boceto.");
  const input=parsed.data;
  const {slug}=await params;
  const trial=isExampleSlug(slug);
  let left:number|undefined;
  try{
    const account=trial?await previewAccount(auth.ctx,slug):await getAccount(auth.ctx,slug);
    if(!account?.edit||!account.contentActive||(trial?!account.manage:!productionAssistantAllowed(auth.ctx,account)))
      return fail(403,"Tu rol no puede generar bocetos para esta cuenta.");
    const example=trial?(await previewState(account.org,slug)).state:null;
    const current=example??await getState(account.id,account.org);
    if(!trial&&!["admin","content"].includes(operationalRole(account.role,auth.ctx.userId,current.document[teamKey])))return fail(403,"El CM prepara el borrador.");
    if(current.revision!==input.revision)return fail(409,"La cuenta cambió. Revisá la última versión.");
    if(!trial&&account.manage&&(await readProfile(account)).document["service-modules"]?.modules.contenidos?.active===false)
      return fail(403,"Contenidos está inactivo.");
    const plan=input.guidelines?(example?editorialPlan(example.knowledge,slug):(await readEditorial(account))?.plan):undefined;
    let prompt;
    try{prompt=sketchPrompt(input,current.document,slug,plan);}
    catch{return fail(409,"Verificá la versión, el canal y la etapa de la pieza antes de generar.");}
    const provider=limitedProvider(process.env,fetch,1600);
    const db=createSupabaseAdminClient();
    const quota=await remaining(db,account.org);
    const id=quota.slots[0];
    if(!id||quota.busy)return fail(429,quota.busy?"Hay otra generación en curso.":"No quedan análisis de prueba.",quota.slots.length);
    const tag=trial?"avans_preview_sketch_v1":"avans_aca_sketch_v1";
    const {error}=await db.from("agent_runs").insert({id,organization_id:account.org,entity_type:tag,status:"running",model,
      input:{channel:input.channel,format:input.format,frames:input.frames.length,guidelines:input.guidelines}});
    if(error)return fail(error.code==="23505"?409:503,"No se pudo reservar el análisis. Revisá el cupo antes de volver a intentar.");
    left=quota.slots.length-1;
    const started=Date.now();
    const finish=(fields:Record<string,unknown>)=>db.from("agent_runs").update(fields).eq("organization_id",account.org)
      .eq("id",id).eq("entity_type",tag).eq("status","running");
    try{
      const {data,usage}=await provider.generateStructured({...prompt,signal:AbortSignal.timeout(45000)});
      const frames=sketchResult(data,input);
      const saved=await finish({status:"succeeded",output:{count:frames.length},
        prompt_tokens:usage?.inputTokens??null,completion_tokens:usage?.outputTokens??null}).select("id").maybeSingle();
      if(saved.error||!saved.data)throw Error("STORE");
      return json({result:{frames,notes:""},remaining:left,meta:{runId:id,provider:provider.id,model,usage,
        durationMs:Date.now()-started,at:new Date().toISOString(),loggedOnServer:true}});
    }catch(error){
      await finish({status:"failed"});
      if(error instanceof Error&&error.message==="REPEATED")return fail(422,"Claude repitió la distribución. Conservamos tu boceto.",left);
      throw error;
    }
  }catch{return fail(503,"No recibimos un boceto completo. Tus cambios siguen disponibles.",left);}
}
