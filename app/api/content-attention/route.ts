import { previewNotice } from "../../../lib/content-workspace/axis-preview";
import { NextResponse } from "next/server";
import { requireApiAuth } from "../../../lib/auth/session";
import { attentionFor, ideaDestinations } from "../../../lib/content-workspace/attention";
import { withProjects } from "../../../lib/content-workspace/idea-projects";
import { accountOverview } from "../../../lib/content-workspace/overview";

export async function GET(){
  const auth=await requireApiAuth();
  if(!auth.ok)return auth.response;
  const headers={"Cache-Control":"private, no-store"};
  if(!auth.ctx)return NextResponse.json({error:"SESSION_REQUIRED"},{status:401,headers});
  try{
    const accounts=await accountOverview(auth.ctx);
    const items=attentionFor(auth.ctx,[...accounts,...await previewNotice(auth.ctx).catch(()=>[])]);
    const clients=ideaDestinations(auth.ctx,accounts);
    // Mantener operativos los avisos y el banco general si el catálogo no responde.
    const destinations=await withProjects(clients,accounts).catch(()=>null);
    return NextResponse.json({
      items,ideaClients:destinations??clients,projectsUnavailable:destinations===null,user:auth.ctx.email
    },{headers});
  }catch{return NextResponse.json({error:"UNAVAILABLE"},{status:503,headers});}
}
