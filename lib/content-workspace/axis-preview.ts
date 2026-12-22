import "server-only";
import { NextResponse } from "next/server";
import { roleIn, type AuthContext } from "../auth/authorize";
import { isSameOrigin } from "../auth/session";
import { createSupabaseAdminClient } from "../supabase/admin";
import { trialEnabled } from "../client-profile/trial";
import { pilotSlots, remaining } from "../client-profile/strategy";
import { workspaceAccounts } from "./access";
import { editExample, exampleState, exampleName,exampleSlug,exampleTasks, type ExampleState } from "./axis-example";

export const exampleTag="avans_preview_axes_v1";
export const inAxisPreview=(env=process.env)=>env.VERCEL_ENV==="preview"&&env.VERCEL_GIT_COMMIT_REF==="avans-ai"&&
  env.VERCEL_GIT_REPO_OWNER?.toLowerCase()==="avans-ai"&&env.VERCEL_GIT_REPO_SLUG==="avans-agency-os"&&
  env.AVANS_AUTH_REQUIRED==="true"&&env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, "")==="https://pxppohtfbbkbodjqqfqb.supabase.co";

export async function previewAccount(ctx:AuthContext){
  if(!inAxisPreview())return null;
  const choices=(await workspaceAccounts(ctx)).filter(a=>a.edit&&a.contentActive&&a.name.trim().toLowerCase()==="aca"&&
    ctx.memberships.some(m=>m.organizationId===a.org&&m.organizationSlug==="avans"&&["admin","project_manager"].includes(m.role)));
  if(choices.length!==1)return null;
  const account=choices[0];
  const admin=roleIn(ctx,account.org)==="admin";
  return {...account,id:exampleSlug,slug:exampleSlug,name:exampleName,manage:admin,edit:admin,acaPilot:null};
}

// El único registro del ensayo es su ejecución ya reservada. Jamás usamos
// los endpoints de escritura del cliente real para el perfil o las tareas.
export async function previewRun(org:string){
  if(!inAxisPreview())throw Error("SCOPE");
  const {data,error}=await createSupabaseAdminClient().from("agent_runs").select("id,output")
    .eq("organization_id",org).eq("entity_type",exampleTag).eq("status","succeeded").in("id",pilotSlots).maybeSingle();
  if(error)throw Error("STORE");
  if(!data)return null;
  const state=data.output as unknown as ExampleState;
  if(state?.knowledge?.clientSlug!==exampleSlug || !Number.isSafeInteger(state.version))throw Error("SCOPE");
  return {id:data.id as string,state};
}

export async function previewNotice(ctx:AuthContext){
  if(!inAxisPreview())return [];
  const account=await previewAccount(ctx);
  if(!account)return [];
  const run=await previewRun(account.org);
  if(!run)return [];
  // La bandeja del rol PM puede consultar, sin conceder gestión de la ficha.
  return [{...account,edit:true,tasks:exampleTasks(run.state)}];
}

const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function previewWorkspace(req:Request,ctx:AuthContext){
  const account=await previewAccount(ctx);
  if(!account)return json({error:"UNAVAILABLE"},403);
  const run=await previewRun(account.org);
  const state=run?.state??exampleState();
  const db=createSupabaseAdminClient();
  if(req.method==="GET"){
    const delivered=exampleTasks(state).some(t=>t.workflow?.stage==="Revisión interna de producción"&&t.status!=="Hecho");
    const enabled=account.manage&&trialEnabled(process.env)&&!run;
    const sketchAi=account.manage&&trialEnabled(process.env)&&!!run&&!delivered;
    const left=enabled||sketchAi?(await remaining(db,account.org)).slots.length:0;
    return json({document:state.document,revision:state.revision,profile:{document:{"knowledge:v1":state.knowledge},revision:state.knowledge.revision},
      axisAi:enabled,sketchAi,attempts:left,manage:account.manage,editable:account.edit&&!delivered,contentActive:true,example:true});
  }
  if(!run||!account.manage||!isSameOrigin(req)||!req.headers.get("content-type")?.startsWith("application/json"))return json({error:"FORBIDDEN"},403);
  if(Number(req.headers.get("content-length"))>220000)return json({error:"SIZE"},413);
  const raw=await req.text();
  if(Buffer.byteLength(raw)>220000)return json({error:"SIZE"},413);
  let next:ExampleState;
  const body=JSON.parse(raw);
  if(body.revision!==(body.scope==="profile"?state.knowledge.revision:state.revision))return json({error:"CONFLICT"},409);
  try{next=editExample(state,body,ctx.name||ctx.email);}
  catch{return json({error:"INVALID_CHANGE"},422);}
  const {data,error}=await db.from("agent_runs").update({output:next}).eq("organization_id",account.org)
    .eq("entity_type",exampleTag).eq("status","succeeded").eq("id",run.id)
    .eq("output->>version",String(state.version)).select("id").maybeSingle();
  if(error)return json({error:"STORE"},503);
  return data?json({revision:body.scope==="profile"?next.knowledge.revision:next.revision}):json({error:"CONFLICT"},409);
}
