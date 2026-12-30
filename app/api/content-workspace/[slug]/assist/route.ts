import { operationalRole, teamKey } from "../../../../../lib/content-workspace/production-team";
import { NextResponse } from "next/server";
import { requireApiAuth, isSameOrigin } from "../../../../../lib/auth/session";
import { getAccount, getState, readEditorial } from "../../../../../lib/content-workspace/access";
import { piecesKey, records } from "../../../../../lib/content-workspace/model";
import { readProfile } from "../../../../../lib/client-profile/access";
import {
  productionAssistantAllowed,
  remaining,
  model,
  limitedProvider,
} from "../../../../../lib/client-profile/strategy";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import {
  jobRequest,
  productionPrompt,
  parseProductionResult,
} from "../../../../../lib/content-workspace/production-ai";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number, message: string, remaining?: number) =>
  NextResponse.json({ message, remaining }, { status, headers });
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!isSameOrigin(req)) return fail(403, "Origen no permitido.");
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  if (!auth.ctx) return fail(401, "Ingresá a tu cuenta.");
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail(415, "Pedido inválido.");
  if (Number(req.headers.get("content-length")) > 24000) return fail(413, "Reducí las notas.");
  const raw = await req.text();
  if (Buffer.byteLength(raw) > 24000) return fail(413, "Reducí las notas.");
  const parsed = jobRequest.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(raw))
      .catch(() => null),
  );
  if (!parsed.success) return fail(400, "Revisá la solicitud.");
  const input = parsed.data;
  let left: number | undefined;
  try {
    const { slug } = await params;
    const account = await getAccount(auth.ctx, slug);
    if (!account || !productionAssistantAllowed(auth.ctx, account))
      return fail(403, "La IA no está habilitada para esta cuenta.");
    if (
      account.manage &&
      (await readProfile(account)).document["service-modules"]?.modules.contenidos?.active === false
    )
      return fail(403, "Servicio inactivo.");
    const { revision, document } = await getState(account.id, account.org);
    if (revision !== input.revision) return fail(409, "La cuenta cambió. Actualizá la vista.");
    const role = operationalRole(account.role, auth.ctx.userId, document[teamKey]);
    const plan = input.guidelines ? (await readEditorial(account))?.plan : undefined;
    let prompt;
    try {
      prompt = productionPrompt(input, document, slug, role, plan);
    } catch (error) {
      if (error instanceof Error && error.message === "EMPTY")
        return fail(422, "Agregá contexto o seleccioná lineamientos aprobados.");
      return fail(403, "Revisá los permisos y la etapa actual.");
    }
    const provider = limitedProvider(process.env, fetch, 1600);
    const db = createSupabaseAdminClient(),
      quota = await remaining(db, account.org),
      id = quota.slots[0];
    if (!id || quota.busy)
      return fail(
        429,
        quota.busy ? "Hay otra generación en curso." : "Se agotó el cupo de prueba.",
        quota.slots.length,
      );
    const tag = "avans_aca_production_v1";
    const { error } = await db
      .from("agent_runs")
      .insert({
        id,
        organization_id: account.org,
        entity_type: tag,
        model,
        status: "running",
        input: { role, task: input.task, guidelines: input.guidelines },
      });
    if (error) return fail(error.code === "23505" ? 409 : 503, "No se pudo reservar el análisis.");
    left = quota.slots.length - 1;
    let status = "failed";
    try {
      const { data } = await provider.generateStructured({ ...prompt, signal: AbortSignal.timeout(45000) });
      const date =
        input.task === "dates"
          ? records(document, piecesKey).find((p) => p.id === input.id)?.values.fecha
          : undefined;
      const result = parseProductionResult(input.task, data, date);
      status = "succeeded";
      return NextResponse.json({ result, remaining: left }, { headers });
    } finally {
      await db
        .from("agent_runs")
        .update({ status })
        .eq("organization_id", account.org)
        .eq("id", id)
        .eq("entity_type", tag)
        .eq("status", "running");
    }
  } catch {
    return fail(503, "Claude no pudo preparar la propuesta. Podés seguir a mano.", left);
  }
}
