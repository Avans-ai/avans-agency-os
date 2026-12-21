/* IA de Contenidos (servidor). GET status · POST copy | improve | variants | tone | wireframe | audit.
 * - Las claves del proveedor viven solo en el servidor (assistant/providers.ts).
 * - Sin proveedor configurado no se simula nada: 503 AI_NOT_CONFIGURED. La auditoría igual
 *   corre las reglas automáticas (sin IA) y lo informa.
 * - Con autenticación, el usuario tiene que poder editar Contenidos del cliente del pedido.
 * - Consumo: ráfaga por usuario, tope diario por cliente, tope de tokens por acción y registro. */
import { NextResponse } from "next/server";
import { createProvider, providerStatus, ProviderError } from "../../../v2/os/assistant/providers";
import { runRuleAudit, type AuditFinding } from "../../../v2/os/modules/content-audit";
import { lines } from "../../../v2/os/modules/content-guidelines-model";
import {readProfile} from "../../../../lib/client-profile/access";
import {editorialContext} from "../../../../lib/client-profile/editorial";
import { getAccount, getState } from "../../../../lib/content-workspace/access";
import { withVerifiedContext } from "../../../../lib/content-workspace/model";
import { isSameOrigin, requireApiAuth } from "../../../../lib/auth/session";

import { buildContentPrompt } from "../../../../lib/content-ai/prompts";
import { ContentAiInputError, OUTPUT, validateContentAiRequest, type ContentAiRequest } from "../../../../lib/content-ai/request";
import { burstLimited, consumeDaily, dailyLimit, dbRunsToday, logContentAiRun } from "../../../../lib/content-ai/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_BODY = 120_000;
const TIMEOUT_MS = 45_000;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function ruleValues(input: ContentAiRequest) {
  const piece = input.piece;
  return { titulo: piece.title, eje: piece.axis, idea: piece.idea, copy: piece.copy, copysPorCanal: piece.copies ? JSON.stringify(piece.copies) : "", canales: JSON.stringify(piece.channels), formatos: JSON.stringify(piece.formats), canal: piece.channels[0] || "", formato: piece.formats[piece.channels[0] || ""] || "", referencia: piece.reference || "" };
}
function ruleAudit(input: ContentAiRequest) {
  const values = input.guidelines.values;
  return runRuleAudit({
    values: ruleValues(input),
    guidelines: {
      forbiddenWords: lines(values.forbiddenWords), avoidExpressions: lines(values.avoidExpressions), allowedWords: lines(values.allowedWords), writingRules: lines(values.writingRules),
      fichaAvoid: input.glossary.avoid, fichaUse: input.glossary.use,
      donts: input.donts.map((item) => ({ text: item.text, examples: item.examples, source: "plan" as const })),
    },
    peers: input.peers.map((peer) => ({ id: peer.id, title: peer.title, copy: peer.copy })),
  });
}

export async function GET(_request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (action !== "status") return json({ error: "Not found" }, 404);
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  return json({ ...providerStatus(), dailyLimit: dailyLimit() });
}

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (request.headers.get("origin") && !isSameOrigin(request)) return json({ error: "FORBIDDEN_ORIGIN" }, 403);
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "PAYLOAD_TOO_LARGE", message: "El contexto es demasiado grande." }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json({ error: "INVALID_REQUEST", message: "JSON inválido." }, 400); }
  let validated: ReturnType<typeof validateContentAiRequest>;
  try { validated = validateContentAiRequest(action, body); } catch (error) {
    if (error instanceof ContentAiInputError) return json({ error: error.code, message: error.message }, error.code === "UNKNOWN_ACTION" ? 404 : 400);
    throw error;
  }
  let { input } = validated;

  // Con autenticación: el usuario debe poder editar Contenidos de ese cliente (no se confía en el rol del navegador).
  let scope: { organizationId: string; clientId: string } | null = null;
  if (auth.ctx) {
    const account = await getAccount(auth.ctx,input.clientSlug);
    if (!account) return json({ error:"CLIENT_NOT_FOUND" },404);
    if (!account.edit) return json({ error:"FORBIDDEN_CLIENT", message:"Tu usuario no puede editar este cliente." },403);
    scope={organizationId:account.org,clientId:account.id};
    try {
      const {document}=await getState(account.id,account.org);
      const profile=account.manage?await readProfile(account):null;
      input=withVerifiedContext(input,document,account.name,editorialContext(profile?.document["knowledge:v1"],account.slug));
    } catch {
      return json({error:"RELOAD",message:"Revisá si se guardaron los últimos lineamientos y actualizá la página."},409);
    }
  }
  const rules = validated.action === "audit" ? ruleAudit(input) : null;
  const provider = createProvider();
  if (!provider) {
    // Sin proveedor no hay IA. La auditoría devuelve solo las reglas automáticas, rotuladas.
    if (rules) return json({ action: "audit", rules, ai: { status: "no-configurada", message: providerStatus().reason }, aiFindings: [], aiCompliances: [] });
    return json({ error: "AI_NOT_CONFIGURED", ...providerStatus() }, 503);
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (burstLimited(auth.ctx ? `user:${auth.ctx.userId}` : `ip:${ip}`)) return json({ error: "RATE_LIMITED", message: "Demasiados pedidos seguidos. Probá en unos minutos." }, 429);
  const limit = dailyLimit();
  const usedToday = await dbRunsToday(auth.ctx, scope?.organizationId ?? null, scope?.clientId ?? null);
  if (auth.ctx && usedToday===null) return json({error:"LIMIT_UNAVAILABLE",message:"No se pudo verificar el consumo. Probá más tarde."},503);
  if ((usedToday !== null && usedToday >= limit) || !consumeDaily(scope?.clientId ?? input.clientSlug, limit)) {
    if (rules) return json({ action: "audit", rules, ai: { status: "error", message: `Se alcanzó el tope diario de ${limit} pedidos de IA para este cliente.` }, aiFindings: [], aiCompliances: [] });
    return json({ error: "DAILY_LIMIT", message: `Se alcanzó el tope diario de ${limit} pedidos de IA para este cliente.` }, 429);
  }

  const output = OUTPUT[validated.action];
  const prompt = buildContentPrompt(validated.action, input);
  const runId = crypto.randomUUID();
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const base = { id: runId, action: validated.action, clientSlug: input.clientSlug, contentId: input.piece.id, provider: provider.id, model: provider.model, guidelinesRevision: input.guidelines.revision, contentVersion: input.piece.version };
  try {
    const { data, usage } = await provider.generateStructured({ ...prompt, schema: output.schema, toolName: output.tool, maxTokens: output.maxTokens, signal: controller.signal });
    let result: unknown;
    try { result = output.parse(data); } catch { throw new ProviderError("La respuesta del proveedor no tiene el formato esperado."); }
    const meta = { runId, provider: provider.id, model: provider.model, usage, durationMs: Date.now() - started, at: new Date().toISOString() };
    if (rules) {
      const audit = result as { findings: Omit<AuditFinding, "id" | "engine">[]; compliances: string[]; summary: string };
      const aiFindings: AuditFinding[] = audit.findings.map((item, index) => ({ ...item, field: item.field === "general" ? undefined : item.field, engine: "ia", id: `IA${String(index + 1).padStart(2, "0")}-${item.category}` }));
      const logged = await logContentAiRun({ ...base, status: "ok", durationMs: meta.durationMs, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, result: { rules, aiFindings, summary: audit.summary } }, { ctx: auth.ctx, organizationId: scope?.organizationId ?? null, clientId: scope?.clientId ?? null });
      return json({ action: "audit", rules, ai: { status: "ok", provider: provider.id, model: provider.model, runId, usage, message: audit.summary }, aiFindings, aiCompliances: audit.compliances, meta: { ...meta, loggedOnServer: logged } });
    }
    const logged = await logContentAiRun({ ...base, status: "ok", durationMs: meta.durationMs, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, result }, { ctx: auth.ctx, organizationId: scope?.organizationId ?? null, clientId: scope?.clientId ?? null });
    return json({ action: validated.action, result, meta: { ...meta, loggedOnServer: logged } });
  } catch (error) {
    const message = error instanceof ProviderError ? error.message : controller.signal.aborted ? "El proveedor tardó demasiado en responder." : "Error desconocido del proveedor.";
    await logContentAiRun({ ...base, status: "error", errorCode: controller.signal.aborted ? "TIMEOUT" : "PROVIDER_ERROR", durationMs: Date.now() - started }, { ctx: auth.ctx, organizationId: scope?.organizationId ?? null, clientId: scope?.clientId ?? null });
    if (rules) return json({ action: "audit", rules, ai: { status: "error", provider: provider.id, model: provider.model, runId, message }, aiFindings: [], aiCompliances: [] });
    return json({ error: "PROVIDER_ERROR", message, runId }, 502);
  } finally {
    clearTimeout(timer);
  }
}
