import { NextResponse } from "next/server";
import { requireApiAuth } from "../../../lib/auth/session";
import { attentionFor } from "../../../lib/content-workspace/attention";
import { accountOverview } from "../../../lib/content-workspace/overview";

export async function GET(){
  const auth=await requireApiAuth();
  if(!auth.ok)return auth.response;
  const headers={"Cache-Control":"private, no-store"};
  if(!auth.ctx)return NextResponse.json({error:"SESSION_REQUIRED"},{status:401,headers});
  try{
    const items=attentionFor(auth.ctx,await accountOverview(auth.ctx));
    return NextResponse.json({items,user:auth.ctx.email},{headers});
  }catch{return NextResponse.json({error:"UNAVAILABLE"},{status:503,headers});}
}
