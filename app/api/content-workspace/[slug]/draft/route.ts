import {operationalRole,teamKey} from "../../../../../lib/content-workspace/production-team";
import { NextResponse } from "next/server";
import { requireApiAuth, isSameOrigin } from "../../../../../lib/auth/session";
import { getAccount, getState, readEditorial } from "../../../../../lib/content-workspace/access";
import { readProfile } from "../../../../../lib/client-profile/access";
import { productionAssistantAllowed, remaining, limitedProvider, model } from "../../../../../lib/client-profile/strategy";
import { draftRequest, draftPrompt, parseDraft } from "../../../../../lib/content-workspace/channel-drafts";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";

export const maxDuration = 60;
const headers = { "Cache-Control":"private, no-store" };
const fail = (status:number,message:string,left?:number) =>
  NextResponse.json({message,remaining:left},{status,headers});

// Solo prepara material. El guardado normal de la pieza conserva el control
// de versiones, la tarea de redacción y el vínculo con la idea de origen.
export async function POST(req:Request, {params}:{params:Promise<{slug:string}>}) {
  if (!isSameOrigin(req)) return fail(403,"Origen no permitido.");
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  if (!auth.ctx) return fail(401,"Ingresá con tu cuenta.");
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail(415,"Pedido inválido.");
  if (Number(req.headers.get("content-length"))>16000) return fail(413,"El texto es demasiado largo.");
  const raw = await req.text();
  if (Buffer.byteLength(raw)>16000) return fail(413,"El texto es demasiado largo.");
  let body:unknown;
  try { body = JSON.parse(raw); } catch { return fail(400,"Pedido inválido."); }
  const parsed = draftRequest.safeParse(body);
  if (!parsed.success) return fail(400,"Revisá el título y los formatos seleccionados.");
  const input = parsed.data;
  let left:number|undefined;
  try {
    const {slug} = await params;
    const account = await getAccount(auth.ctx,slug);
    if (!account?.edit || !account.contentActive || !productionAssistantAllowed(auth.ctx,account))
      return fail(403,"La generación de contenidos no está habilitada para esta cuenta.");
    const current = await getState(account.id,account.org);
    if(!["admin","content"].includes(operationalRole(account.role,auth.ctx.userId,current.document[teamKey])))return fail(403,"El CM prepara el borrador.");
    if (current.revision!==input.revision) return fail(409,"La cuenta cambió. Revisá los datos antes de continuar.");
    const profile = account.manage ? await readProfile(account) : null;
    if (profile?.document["service-modules"]?.modules.contenidos?.active===false) return fail(403,"Contenidos está inactivo.");
    const plan = input.guidelines || input.axis ? (await readEditorial(account))?.plan : undefined;
    const prompt = draftPrompt(input,current.document,slug,plan);
    const db = createSupabaseAdminClient();
    const provider = limitedProvider();
    const quota = await remaining(db,account.org);
    const id = quota.slots[0];
    if (!id || quota.busy) return fail(429,quota.busy?"Hay otra generación en curso.":"Se agotó el cupo de prueba.",quota.slots.length);
    // Las ideas y las fichas usan este mismo conjunto de reservas entre todos los usuarios.
    const {error} = await db.from("agent_runs").insert({
      id,organization_id:account.org,entity_type:"avans_aca_content_v1",status:"running",model,
      input:{channels:input.destinations.length,guidelines:input.guidelines},
    });
    if (error) return fail(error.code==="23505"?409:503,"No se pudo reservar una generación.");
    left = quota.slots.length-1;
    let status = "failed";
    try {
      const {data} = await provider.generateStructured({...prompt,signal:AbortSignal.timeout(48000)});
      const draft = parseDraft(data,input,model,new Date().toISOString());
      status = "succeeded";
      return NextResponse.json({draft,remaining:left},{headers});
    } finally {
      await db.from("agent_runs").update({status}).eq("organization_id",account.org).eq("id",id).eq("status","running");
    }
  } catch(error) {
    if (error instanceof Error && error.message==="AXIS") return fail(409,"El eje ya no está disponible en este cliente.");
    return fail(503,"No se pudo preparar una propuesta completa para todos los canales.",left);
  }
}
