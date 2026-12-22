import { NextResponse } from "next/server";
import { requireApiAuth,isSameOrigin } from "../../../../../lib/auth/session";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import { getAccount,getState } from "../../../../../lib/content-workspace/access";
import { ideaProjects } from "../../../../../lib/content-workspace/idea-projects";
import { records } from "../../../../../lib/content-workspace/model";
import { readProfile } from "../../../../../lib/client-profile/access";
import { audioLimit,captureRecord,ideaId,ideaKey,validVoice,voicePath } from "../../../../../lib/content-workspace/idea";

type Route={params:Promise<{slug:string}>};
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail=(status:number)=>NextResponse.json({error:"IDEA_UNAVAILABLE"},{status,headers});

async function handle(req:Request,context:Route) {
  const auth=await requireApiAuth();
  if(!auth.ok)return auth.response;
  if(!auth.ctx)return fail(401);
  const {slug}=await context.params;
  const account=await getAccount(auth.ctx,slug);
  if(!account?.contentActive)return fail(403);
  if(account.manage && (await readProfile(account)).document["service-modules"]?.modules.contenidos?.active===false)return fail(403);
  const db=createSupabaseAdminClient();
  const bucket=db.storage.from("avans-client-files");
  const current=await getState(account.id,account.org);
  if(req.method==="GET"){
    const id=new URL(req.url).searchParams.get("id")||"";
    if(!ideaId.test(id)||!records(current.document,ideaKey).some(x=>x.id===id&&x.client===slug&&x.values.audio==="wav"))return fail(404);
    const {data,error}=await bucket.download(voicePath(account.org,account.id,id));
    if(error||!data||data.size>audioLimit)return fail(404);
    return new Response(data,{headers:{...headers,"Content-Type":"audio/wav","Content-Disposition":'inline; filename="idea.wav"'}});
  }
  if(!isSameOrigin(req)||!account.edit||!["admin","pm","content","designer"].includes(account.role))return fail(403);
  if(!req.headers.get("content-type")?.startsWith("multipart/form-data"))return fail(415);
  if(Number(req.headers.get("content-length"))>audioLimit+24000)return fail(413);
  const form=await req.formData();
  const id=String(form.get("id")||"");
  const text=form.get("text"), audio=form.get("voice");
  if(!ideaId.test(id)||typeof text!=="string"||text.length>3000||(!text.trim()&&!audio))return fail(422);
  // En la cuenta se sincroniza la versión abierta. La captura global no abre
  // el documento: verifica el destino y agrega a la versión recién leída.
  // En ambos casos la escritura compara esa versión en la base.
  if(form.has("target")){
    if(form.has("revision")||form.get("target")!==account.id)return fail(409);
  }else if(String(current.revision)!==form.get("revision"))return fail(409);
  let project;
  if(form.has("projectId")){
    const projectId=form.get("projectId");
    if(!form.has("target")||typeof projectId!=="string"||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(projectId))return fail(422);
    const projects=await ideaProjects([account],projectId);
    project=projects.get(account.id)?.find(p=>p.id===projectId);
    if(!project)return fail(403);
  }
  const file=voicePath(account.org,account.id,id);
  const {record,document}=captureRecord(current.document,slug,id,auth.ctx.name||auth.ctx.email,text,!!audio,new Date().toISOString(),project);
  if(audio){
    if(typeof audio==="string"||audio.size>audioLimit)return fail(413);
    const raw=Buffer.from(await audio.arrayBuffer());
    if(!validVoice(raw))return fail(422);
    const {error}=await bucket.upload(file,raw,{contentType:"audio/wav",upsert:false});
    if(error)return fail(502);
  }
  const patch={revision:current.revision+1,document,updated_by:auth.ctx.userId};
  const mutation=current.revision?db.from("content_workspaces").update(patch)
    .eq("organization_id",account.org).eq("client_id",account.id).eq("revision",current.revision)
    :db.from("content_workspaces").insert({...patch,organization_id:account.org,client_id:account.id});
  const {data,error}=await mutation.select("revision").maybeSingle();
  if(!data||error){
    // Solo el objeto recién creado si la base confirmó que se perdió la carrera.
    if(audio&&(!error||error.code==="23505"))await bucket.remove([file]);
    return fail(!error||error.code==="23505"?409:503);
  }
  return NextResponse.json({record,revision:data.revision},{headers});
}

export const POST=(req:Request,context:Route)=>handle(req,context).catch(()=>fail(503));
export const GET=POST;
