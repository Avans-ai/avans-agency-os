import {operationalRole,teamKey} from "../../../../../lib/content-workspace/production-team";
import {NextResponse} from "next/server";
import {isSameOrigin,requireApiAuth} from "../../../../../lib/auth/session";
import {createSupabaseAdminClient} from "../../../../../lib/supabase/admin";
import {getAccount,getState} from "../../../../../lib/content-workspace/access";
import {readProfile} from "../../../../../lib/client-profile/access";
import {isExampleSlug} from "../../../../../lib/content-workspace/axis-example";
import {atPM,previewAccount,previewState,storePreview} from "../../../../../lib/content-workspace/axis-preview";
import {documentLimit} from "../../../../../lib/content-workspace/model";
import {originalItems,originalsRequest,originalTarget,verifyOriginal} from "../../../../../lib/content-workspace/originals";
import {canUploadOriginal} from "../../../../v2/os/modules/content-workflow";

export const maxDuration=60;
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(status:number)=>json({error:"ORIGINAL_UNAVAILABLE"},status);

export async function POST(request:Request,{params}:{params:Promise<{slug:string}>}){
  if(!isSameOrigin(request))return fail(403);
  const auth=await requireApiAuth();
  if(!auth.ok)return auth.response;
  if(!auth.ctx)return fail(401);
  if(!request.headers.get("content-type")?.startsWith("application/json"))return fail(415);
  if(Number(request.headers.get("content-length"))>8192)return fail(413);
  const raw=await request.text();
  if(Buffer.byteLength(raw)>8192)return fail(413);
  const parsed=originalsRequest.safeParse(await Promise.resolve().then(()=>JSON.parse(raw)).catch(()=>null));
  if(!parsed.success)return fail(422);
  const req=parsed.data;
  const ctx=auth.ctx;
  const {slug}=await params;
  try{
    const example=isExampleSlug(slug);
    const account=example?await previewAccount(ctx,slug):await getAccount(ctx,slug);
    if(!account?.contentActive)return fail(403);
    if(!example&&account.manage&&(await readProfile(account)).document["service-modules"]?.modules.contenidos?.active===false)return fail(403);
    const draft=example?await previewState(account.org,slug):null;
    const state=draft?.state??await getState(account.id,account.org);
    const target=originalTarget(state.document,slug,req);
    if(!target)return fail(404);
    const db=createSupabaseAdminClient();
    const bucket=db.storage.from("avans-client-files");
    const path=(item:typeof target.items[number])=>target.path(account.org,account.id,item);
    if(req.action==="list"){
      if(!target.items.length)return json({items:[]});
      const {data,error}=await bucket.createSignedUrls(target.items.map(path),3600);
      if(error)return fail(503);
      const items=target.items.map(item=>({index:item.index,video:item.type==="video/mp4",
        url:data.find(row=>row.path===path(item))?.signedUrl}));
      if(items.some(item=>!item.url))return fail(503);
      return json({items});
    }
    const role=target.record.values.calendario?operationalRole(account.role,ctx.userId,state.document[teamKey]):account.role;
    if(!account.edit||(draft&&atPM(draft.state))||
       !(role==="admin"||role==="pm"||role==="content"||role==="designer")||
       !canUploadOriginal(target.record,role))return fail(403);
    if(req.revision!==state.revision)return fail(409);
    const items=originalItems(req,ctx.userId);
    if(req.action==="prepare"){
      const uploads=await Promise.all(items.map(async item=>{
        const {data,error}=await bucket.createSignedUploadUrl(path(item),{upsert:false});
        if(error||!data)throw Error("SIGN");
        return {id:item.id,url:data.signedUrl};
      }));
      return json({uploads});
    }
    // No se publica ninguna lámina si la selección llegó incompleta. Cada objeto
    // es inmutable y está acotado a autor, cuenta, pieza, canal, revisión y posición.
    for(const [i,item] of items.entries()){
      const {data,error}=await bucket.download(path(item));
      if(error||!data||!await verifyOriginal(data,req.files[i]))return fail(422);
    }
    const document=target.merge(items);
    if(Buffer.byteLength(JSON.stringify(document))>documentLimit)return fail(413);
    const revision=state.revision+1;
    if(draft){
      if(!await storePreview(account.org,draft,{...draft.state,document,revision,version:draft.state.version+1}))return fail(409);
    }else{
      const {data,error}=await db.from("content_workspaces").update({document,revision,updated_by:ctx.userId})
        .eq("organization_id",account.org).eq("client_id",account.id).eq("revision",state.revision).select("revision").maybeSingle();
      if(error)return fail(503);
      if(!data)return fail(409);
    }
    return json({revision});
  }catch{return fail(503);}
}
