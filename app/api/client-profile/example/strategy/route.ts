import { requireApiAuth, isSameOrigin } from "../../../../../lib/auth/session";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import { trialOrganization } from "../../../../../lib/client-profile/trial";
import {
  runStrategy,
  exampleSlot,
} from "../../../../../lib/client-profile/strategy";
import {
  strategyExample,
  checkExampleAnalysis,
} from "../../../../../lib/client-profile/strategy-example";
export const maxDuration = 75;
const send = (json: unknown, status = 200) =>
  Response.json(json, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const org = trialOrganization(auth.ctx);
  if (!org || !auth.ctx || !isSameOrigin(req))
    return send({ error: "FORBIDDEN" }, 403);
  if (
    new URL(req.url).search ||
    (req.body && !(await req.body.getReader().read()).done)
  )
    return send({ error: "FIXED_INPUT" }, 400);
  try {
    const db = createSupabaseAdminClient(),
      { sources } = await strategyExample();
    const { data, error } = await db
      .from("agent_runs")
      .select("status,output")
      .eq("id", exampleSlot)
      .eq("entity_type", "avans_strategy_example_v1")
      .eq("organization_id", org)
      .maybeSingle();
    if (error) throw Error("STORE");
    if (data && data.status !== "succeeded")
      return send(
        {
          message:
            data.status === "running"
              ? "Ya hay un análisis iniciado. Volvé a consultar en unos segundos."
              : "No se pudo completar el ejemplo. Se bloqueó un segundo consumo.",
        },
        409,
      );
    const result = data
      ? data.output.strategy
      : await runStrategy(db, { org, ctx: auth.ctx, sources });
    return send({ data: checkExampleAnalysis(result, sources) });
  } catch {
    return send(
      {
        message:
          "No pudimos recuperar un análisis verificado. Revisá la disponibilidad de Claude.",
      },
      503,
    );
  }
}
