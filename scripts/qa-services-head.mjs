import { createClient } from "@supabase/supabase-js";
const env=process.env;
const allowed="https://pxppohtfbbkbodjqqfqb.supabase.co";
if(env.VERCEL_ENV!=="preview"||env.VERCEL_GIT_COMMIT_REF!=="avans-ai"||env.VERCEL_GIT_REPO_OWNER?.toLowerCase()!=="avans-ai"||env.VERCEL_GIT_REPO_SLUG!=="avans-agency-os"||env.VERCEL_GIT_COMMIT_MESSAGE?.trim()!=="QA temporal · consulta de cuenta activa · solo HEAD"||Date.now()>Date.parse("2026-12-21T19:19:00Z")||env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,"")!==allowed||!env.SUPABASE_SERVICE_ROLE_KEY)throw Error("QA_SCOPE");
const db=createClient(allowed,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(url,init)=>{
 if(init?.method!=="HEAD"||new URL(String(url)).origin!==allowed)throw Error("QA_ONLY");
 return fetch(url,{...init,redirect:"error",signal:AbortSignal.timeout(9000)});
}}});
const check={head:true,count:"exact"};
const probe="00000000-0000-0000-0000-000000000000";
const client=await db.from("clients").select("id",check).eq("slug","aca").ilike("name","aca").is("archived_at",null);
if(client.error||client.count!==1)throw Error("CHECK_CLIENT");
console.log("Avans OS · consulta de cuenta verificada");