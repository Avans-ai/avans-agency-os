import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { roleIn, type AuthContext } from "../auth/authorize";
import { isSameOrigin } from "../auth/session";
import { createSupabaseAdminClient } from "../supabase/admin";
import { trialEnabled } from "../client-profile/trial";
import { pilotSlots, remaining } from "../client-profile/strategy";
import { workspaceAccounts } from "./access";
import { editExample, exampleState, exampleName,exampleSlug,practiceSlug,isExampleSlug,exampleTasks, type ExampleState } from "./axis-example";

export const exampleTag="avans_preview_axes_v1";
export const inAxisPreview=(env=process.env)=>env.VERCEL_ENV==="preview"&&env.VERCEL_GIT_COMMIT_REF==="avans-ai"&&
  env.VERCEL_GIT_REPO_OWNER?.toLowerCase()==="avans-ai"&&env.VERCEL_GIT_REPO_SLUG==="avans-agency-os"&&
  env.AVANS_AUTH_REQUIRED==="true"&&env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, "")==="https://pxppohtfbbkbodjqqfqb.supabase.co";

export async function previewAccount(ctx:AuthContext,slug:string=exampleSlug){
  if(!inAxisPreview()||!isExampleSlug(slug))return null;
  const choices=(await workspaceAccounts(ctx)).filter(a=>a.contentActive&&a.name.trim().toLowerCase()==="aca"&&
    ctx.memberships.some(m=>m.organizationId===a.org&&m.organizationSlug==="avans"&&["admin","project_manager","content_manager","designer"].includes(m.role)));
  if(choices.length!==1)return null;
  const account=choices[0];
  const admin=account.edit&&roleIn(ctx,account.org)==="admin";
  return {...account,id:slug,slug,name:slug===practiceSlug?"ACA · Taller de bocetos":exampleName,manage:admin,edit:admin,acaPilot:null};
}

// Un documento por ensayo y organización. Conserva las versiones anteriores
// y usa una clave fuera de las reservas de Claude para las ediciones manuales.
function editorKey(org:string,slug:string){
  const id=createHash("sha256").update(JSON.stringify(["avans-ai:editor:v1",org,slug])).digest("hex");
  return [id.slice(0,8),id.slice(8,12),"8"+id.slice(13,16),"a"+id.slice(17,20),id.slice(20,32)].join("-");
}
type Snapshot={id:string|null;state:ExampleState};
export async function previewRun(org:string,slug:string=exampleSlug){
  if(!inAxisPreview()||!isExampleSlug(slug))throw Error("SCOPE");
  const key=editorKey(org,slug);
  const {data,error}=await createSupabaseAdminClient().from("agent_runs").select("id,output")
    .eq("organization_id",org).eq("entity_type",exampleTag).eq("status","succeeded")
    .in("id",slug===practiceSlug?[key]:[...pilotSlots,key]).maybeSingle();
  if(error)throw Error("STORE");
  if(!data)return null;
  const state=data.output as unknown as ExampleState;
  if(state?.knowledge?.clientSlug!==slug || !Number.isSafeInteger(state.version))throw Error("SCOPE");
  return {id:data.id as string,state};
}

export async function previewState(org:string,slug:string):Promise<Snapshot>{
  const current=await previewRun(org,slug);
  if(current)return current;
  const seed=slug===practiceSlug?(await previewRun(org))?.state:undefined;
  return {id:null,state:exampleState(slug,seed)};
}

export async function storePreview(org:string,previous:Snapshot,next:ExampleState){
  const slug=previous.state.knowledge.clientSlug;
  if(!inAxisPreview()||!isExampleSlug(slug)||next.knowledge.clientSlug!==slug||next.version!==previous.state.version+1)throw Error("SCOPE");
  const db=createSupabaseAdminClient().from("agent_runs");
  const query=previous.id?db.update({output:next}).eq("organization_id",org)
      .eq("entity_type",exampleTag).eq("status","succeeded").eq("id",previous.id)
      .eq("output->>version",String(previous.state.version))
    :db.insert({id:editorKey(org,slug),organization_id:org,entity_type:exampleTag,status:"succeeded",input:{kind:"preview-document",slug},output:next});
  const {data,error}=await query.select("id").maybeSingle();
  if(error&&error.code!=="23505")throw Error("STORE");
  return !!data;
}
export const hasAxes=(state:ExampleState)=>!!state.knowledge.plan.modules.contenidos?.some(i=>i.axisRefs);
export const atPM=(state:ExampleState)=>exampleTasks(state).some(t=>t.workflow?.stage==="Revisión interna de producción"&&t.status!=="Hecho");

export async function previewNotice(ctx:AuthContext){
  if(!inAxisPreview())return [];
  const account=await previewAccount(ctx);
  if(!account||!(account.manage||account.role==="pm"))return [];
  const run=await previewRun(account.org);
  if(!run||!atPM(run.state))return [];
  // La bandeja del rol PM puede consultar, sin conceder gestión de la ficha.
  return [{...account,edit:true,tasks:exampleTasks(run.state)}];
}

const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function previewWorkspace(req:Request,ctx:AuthContext,slug:string){
  const account=await previewAccount(ctx,slug);
  if(!account)return json({error:"UNAVAILABLE"},403);
  const snapshot=await previewState(account.org,slug);
  const {state}=snapshot;
  const delivered=atPM(state);
  if(req.method==="GET"){
    const sketchAi=account.manage&&trialEnabled(process.env)&&!delivered;
    const axisAi=sketchAi&&slug===exampleSlug&&!hasAxes(state);
    const left=sketchAi?(await remaining(createSupabaseAdminClient(),account.org)).slots.length:0;
    return json({document:state.document,revision:state.revision,
      profile:account.manage?{document:{"knowledge:v1":state.knowledge},revision:state.knowledge.revision}:null,
      axisAi,sketchAi,attempts:left,manage:account.manage,editable:account.edit&&!delivered,contentActive:true,example:true});
  }
  if(delivered||!account.manage||!isSameOrigin(req)||!req.headers.get("content-type")?.startsWith("application/json"))return json({error:"FORBIDDEN"},403);
  if(Number(req.headers.get("content-length"))>220000)return json({error:"SIZE"},413);
  const raw=await req.text();
  if(Buffer.byteLength(raw)>220000)return json({error:"SIZE"},413);
  let next:ExampleState;
  let scope;
  try{
    const body=JSON.parse(raw);
    scope=body.scope;
    if(body.revision!==(scope==="profile"?state.knowledge.revision:state.revision))return json({error:"CONFLICT"},409);
    next=editExample(state,body,ctx.name||ctx.email);
  }catch{return json({error:"INVALID_CHANGE"},422);}
  if(!await storePreview(account.org,snapshot,next))return json({error:"CONFLICT"},409);
  return json({revision:scope==="profile"?next.knowledge.revision:next.revision});
}
