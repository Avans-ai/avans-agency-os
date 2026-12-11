import "server-only";
/* IA de Contenidos · control de consumo y registro de ejecuciones.
 * - Ráfaga: hasta 20 pedidos cada 5 minutos por usuario (o por IP en la preview).
 * - Tope diario por cliente: CONTENT_AI_DAILY_LIMIT (100 por defecto).
 *   En serverless los contadores en memoria son orientativos; con la base configurada el tope
 *   diario se cuenta en `content_ai_runs`.
 * - Registro: una línea JSON por ejecución en los logs del servidor (sin textos del cliente) y,
 *   con autenticación y Supabase configurados, una fila en `content_ai_runs`. */
import { createSupabaseAdminClient } from "../supabase/admin";
import type { AuthContext } from "../auth/authorize";

const WINDOW_MS = 5 * 60_000;
const BURST = 20;
const burst = new Map<string, number[]>();
const daily = new Map<string, number>();

export function dailyLimit(env: Record<string, string | undefined> = process.env) {
  const value = Number(env.CONTENT_AI_DAILY_LIMIT);
  return Number.isInteger(value) && value > 0 && value <= 5000 ? value : 100;
}
export function burstLimited(key: string, now = Date.now()) {
  const recent = (burst.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
  recent.push(now);
  burst.set(key, recent);
  return recent.length > BURST;
}
function dayKey(clientKey: string, now = new Date()) {
  return `${clientKey}:${now.toISOString().slice(0, 10)}`;
}
/** Cuenta un pedido del día para el cliente; devuelve false si ya alcanzó el tope. */
export function consumeDaily(clientKey: string, limit = dailyLimit()) {
  const key = dayKey(clientKey);
  const used = daily.get(key) ?? 0;
  if (used >= limit) return false;
  daily.set(key, used + 1);
  return true;
}

export type ContentAiRunLog = {
  id: string; action: string; clientSlug: string; contentId: string; provider: string; model: string;
  status: "ok" | "error"; errorCode?: string; durationMs: number; inputTokens?: number; outputTokens?: number;
  guidelinesRevision: number; contentVersion: string; result?: unknown;
};
/** Ejecuciones registradas hoy en la base para el cliente (tope diario real con persistencia). */
export async function dbRunsToday(ctx: AuthContext | null, organizationId: string | null, clientId: string | null) {
  if (!ctx || !organizationId || !clientId) return null;
  try {
    const admin = createSupabaseAdminClient();
    const since = new Date(); since.setUTCHours(0, 0, 0, 0);
    const { count, error } = await admin.from("content_ai_runs").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("client_id", clientId).gte("created_at", since.toISOString());
    return error ? null : count ?? 0;
  } catch { return null; }
}
/** Registra la ejecución. Devuelve true solo si quedó guardada en la base. */
export async function logContentAiRun(run: ContentAiRunLog, scope: { ctx: AuthContext | null; organizationId: string | null; clientId: string | null }) {
  console.info(JSON.stringify({ event: "content_ai_run", id: run.id, action: run.action, client: run.clientSlug, provider: run.provider, model: run.model, status: run.status, error: run.errorCode, ms: run.durationMs, inputTokens: run.inputTokens, outputTokens: run.outputTokens }));
  if (!scope.ctx || !scope.organizationId || !scope.clientId) return false;
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from("content_ai_runs").insert({
      id: run.id, organization_id: scope.organizationId, client_id: scope.clientId, content_key: run.contentId, action: run.action,
      provider: run.provider, model: run.model, status: run.status, error_code: run.errorCode ?? null, duration_ms: run.durationMs,
      input_tokens: run.inputTokens ?? null, output_tokens: run.outputTokens ?? null, guidelines_revision: run.guidelinesRevision,
      content_version: run.contentVersion, result: run.result ?? null, created_by: scope.ctx.userId,
    });
    return !error;
  } catch { return false; }
}
