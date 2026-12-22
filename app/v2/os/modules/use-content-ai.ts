"use client";
import { ensureSharedSaved,sharedOpen,sharedSketchAi,sharedAccess,sharedRevisions,updateSharedAttempts } from "../shared-cache";
import {composition,type Composition} from "./sketch-layout";
import type {Wireframe} from "./content-wireframe";

/* IA de Contenidos en el navegador: arma el contexto del cliente abierto (lineamientos, ejes,
 * aprendizajes aprobados, documentos y contenidos anteriores) y llama a /api/content-ai.
 * La clave del proveedor nunca llega acá. Sin proveedor configurado no se simula ninguna
 * respuesta: se informa la dependencia y la revisión inteligente corre solo con reglas. */
import { useCallback, useEffect, useState } from "react";
import { useKnowledge } from "../knowledge/use-knowledge";
import type { OsClient } from "../os-data";
import { contentHash, buildAuditRun, runRuleAudit, type AuditAiInfo, type AuditFinding, type AuditRun } from "./content-audit";
import { channelCopy, pieceChannels, pieceFormats } from "./content-channels";
import { contentState, contentVersionLabel } from "./content-workflow";
import type { ModuleRecord } from "./types";
import type { ContentGuidelinesApi } from "./use-content-guidelines";

export type ContentAiStatus = { configured: boolean; provider: string | null; model: string | null; reason: string; dailyLimit?: number; unreachable?: boolean };
export type ContentAiAction = "copy" | "improve" | "variants" | "tone" | "wireframe";
export type AiProposal = { label: string; headline: string; copy: string; explanation: string; changes: { what: string; why: string; rule: string }[] };
export type AiMeta = { runId: string; provider: string; model: string; usage?: { inputTokens?: number; outputTokens?: number }; durationMs: number; at: string; loggedOnServer?: boolean };
export type AiWireframe = { frames: (Composition & { kind: "imagen" | "lamina" | "pantalla" | "escena"; title: string; text: string; visual: string; duration: string })[]; notes: string };
export type AiOptions = { frames?: (Required<Composition> & {title:string;text:string;visual:string;duration:string})[];tone?: string; instruction?: string; channel?: string; format?: string; findings?: { element: string; rule: string; reason: string; recommendation: string }[] };

let statusPromise: Promise<ContentAiStatus> | null = null;
function fetchStatus(): Promise<ContentAiStatus> {
  statusPromise ??= fetch("/api/content-ai/status", { cache: "no-store" })
    .then(async (response) => response.ok ? await response.json() as ContentAiStatus : { configured: false, provider: null, model: null, reason: `El servicio de IA respondió ${response.status}.`, unreachable: true })
    .catch(() => ({ configured: false, provider: null, model: null, reason: "No se pudo consultar el servicio de IA.", unreachable: true }));
  return statusPromise;
}
export function useContentAiStatus() {
  const [status, setStatus] = useState<ContentAiStatus | null>(null);
  useEffect(() => { let alive = true; fetchStatus().then((value) => { if (alive) setStatus(value); }); return () => { alive = false; }; }, []);
  return status;
}

const MESSAGES: Record<string, string> = {
  AI_NOT_CONFIGURED: "IA no configurada en el servidor.",
  RATE_LIMITED: "Demasiados pedidos seguidos. Probá en unos minutos.",
  DAILY_LIMIT: "Se alcanzó el tope diario de pedidos de IA de este cliente.",
  CLIENT_MISMATCH: "El contexto mezclaba datos de otro cliente: no se envió.",
  FORBIDDEN_CLIENT: "Tu usuario no puede usar la IA en Contenidos de este cliente.",
  PAYLOAD_TOO_LARGE: "El contexto es demasiado grande para enviarlo.",
};

export function useContentAi(client: OsClient, guidelines: ContentGuidelinesApi, refs: { pieces: ModuleRecord[]; axes: ModuleRecord[] }) {
  const { k } = useKnowledge(client);
  const status = useContentAiStatus();

  const request = useCallback((record: ModuleRecord, options: AiOptions = {}) => {
    const v = record.values;
    // En el editor, trabajar sobre la red elegida. La auditoría recibe todas las variantes activas.
    const channels = options.channel ? [options.channel] : pieceChannels(v);
    const formats = pieceFormats(v);
    const copy = options.channel ? channelCopy(v, options.channel) : (v.copy || "");
    const copies = !options.channel && v.copysPorCanal
      ? Object.fromEntries(channels.map((channel) => [channel, channelCopy(v, channel)])) : undefined;
    const axis = refs.axes.find((item) => item.id === v.eje);
    const documents = sharedOpen()?[]:(k.sources || []).filter((source) => source.clientSlug === client.slug && !source.demo && source.status !== "failed")
      .slice(0, 12).map((source) => ({ clientSlug: client.slug, title: source.title.slice(0, 200), summary: (source.notes || source.rawText || "").replace(/\s+/g, " ").slice(0, 600) }));
    return {
      clientSlug: client.slug, clientName: client.name,
      piece: {
        id: record.id, clientSlug: record.client, fingerprint:contentHash(v), title: v.titulo || "", axis: axis?.values.nombre || "",
        idea: (v.idea || "").slice(0, 1500), copy, copies, channels,
        formats: options.channel ? { [options.channel]: options.format || formats[options.channel] || "" } : formats,
        reference: v.referencia || "", state: contentState(record), version: contentVersionLabel(record),
      },
      guidelines: { clientSlug: client.slug, revision: guidelines.reviewRevision, values: Object.fromEntries(Object.entries(guidelines.values).filter(([, value]) => value).map(([key, value]) => [key, value.slice(0, 4000)])) },
      glossary: { use: guidelines.glossary.use.slice(0, 80), avoid: guidelines.glossary.avoid.slice(0, 80) },
      donts: guidelines.audit.donts.slice(0, 40).map((item) => ({ text: item.text.slice(0, 400), examples: (item.examples || "").slice(0, 400) })),
      axes: refs.axes.filter((item) => item.client === client.slug).slice(0, 30).map((item) => ({ clientSlug: client.slug, id: item.id, name: item.values.nombre || "", description: (item.values.descripcion || item.values.objetivo || "").slice(0, 600) })),
      learnings: guidelines.approved.slice(0, 30).map((item) => ({ clientSlug: client.slug, kind: item.kind, text: item.text.slice(0, 600) })),
      peers: refs.pieces.filter((item) => item.client === client.slug && item.id !== record.id && (item.values.copy || item.values.titulo)).slice(0, 40).map((item) => ({ clientSlug: client.slug, id: item.id, title: (item.values.titulo || "").slice(0, 200), copy: (item.values.copy || "").slice(0, 1200) })),
      documents,
      options,
    };
  }, [client.name, client.slug, guidelines, k.sources, refs.axes, refs.pieces]);

  const call = useCallback(async (action: ContentAiAction | "audit", record: ModuleRecord, options: AiOptions = {}) => {
    await ensureSharedSaved();
    const response = await fetch(`/api/content-ai/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request(record, options)) });
    const body = await response.json().catch(() => ({})) as { error?: string; message?: string; reason?: string };
    if (!response.ok) throw new Error(body.error === "AI_NOT_CONFIGURED" ? `${MESSAGES.AI_NOT_CONFIGURED} ${body.reason || ""}`.trim() : body.message || MESSAGES[body.error || ""] || `La IA respondió ${response.status}.`);
    return body;
  }, [request]);

  /** Propuestas de copy (generar, mejorar, alternativas o tono). Nunca se guardan solas. */
  const propose = useCallback(async (action: Exclude<ContentAiAction, "wireframe">, record: ModuleRecord, options: AiOptions = {}) => {
    const body = await call(action, record, options) as unknown as { result: { proposals: AiProposal[]; notes: string[] }; meta: AiMeta };
    return body;
  }, [call]);
  const wireframe = useCallback(async (record: ModuleRecord, channel: string, format: string, previous:Wireframe|null, include:boolean, signal:AbortSignal) => {
    const frames=previous?.frames.map((f,i)=>({title:f.title,text:f.text||"",visual:f.visual||"",duration:f.duration||"",...composition(f,i,previous.frames.length)}))??[];
    type Reply={result: AiWireframe;meta:AiMeta};
    if(!sharedSketchAi(client.slug)){
      return await call("wireframe",record,{channel,format,frames}) as unknown as Reply;
    }
    await ensureSharedSaved();
    const versions=sharedRevisions();
    const slug=client.slug;
    if(!versions||!sharedAccess(slug)||record.client!==slug||signal.aborted)throw Error("Revisá la cuenta antes de generar.");
    const res=await fetch("/api/content-workspace/"+encodeURIComponent(slug)+"/sketch",{
      method:"POST",headers:{"Content-Type":"application/json"},signal,
      body:JSON.stringify({pieceId:record.id,updatedAt:record.updatedAt,channel,format,revision:versions.revision,guidelines:include,frames}),
    });
    const body=await res.json().catch(()=>({}));
    updateSharedAttempts(slug,body.remaining);
    if(!res.ok)throw Error(body.message||"No se pudo obtener el boceto.");
    const now=sharedRevisions();
    if(!sharedAccess(slug)||!now||now.revision!==versions.revision||now.profileRevision!==versions.profileRevision)
      throw Error("La pieza o el plan cambiaron mientras se preparaba la propuesta. Revisá la versión guardada.");
    return body as Reply;
  }, [call,client.slug]);

  /** Revisión inteligente: reglas siempre; IA solo si el servidor la tiene configurada. */
  const audit = useCallback(async (record: ModuleRecord, actor: string): Promise<AuditRun> => {
    const at = new Date().toISOString();
    const id = `AUD-${Date.now().toString(36).toUpperCase()}`;
    const base = { id, at, actor, contentVersion: contentVersionLabel(record), values: record.values, guidelinesRevision: guidelines.reviewRevision };
    try {
      const body = await call("audit", record) as unknown as { rules: { findings: AuditFinding[]; compliances: string[] }; ai: AuditAiInfo; aiFindings: AuditFinding[]; aiCompliances: string[]; meta?: AiMeta };
      const rules=sharedOpen()?body.rules:runRuleAudit({values:record.values,guidelines:guidelines.audit,peers:refs.pieces.filter(item=>item.client===client.slug&&item.id!==record.id).map(item=>({id:item.id,title:item.values.titulo,copy:item.values.copy||""}))});
      const run = buildAuditRun({ ...base, rules, ai: body.ai, aiFindings: body.aiFindings, aiCompliances: body.aiCompliances });
      return { ...run, loggedOnServer: Boolean(body.meta?.loggedOnServer) };
    } catch (error) {
      // Sin servidor de IA disponible, las reglas corren igual en el navegador (mismo código) y se informa.
      const rules = runRuleAudit({ values: record.values, guidelines: guidelines.audit, peers: refs.pieces.filter((item) => item.client === client.slug && item.id !== record.id).map((item) => ({ id: item.id, title: item.values.titulo || "", copy: item.values.copy || "" })) });
      return buildAuditRun({ ...base, rules, ai: { status: "error", message: error instanceof Error ? error.message : "No se pudo consultar la IA." } });
    }
  }, [call, client.slug, guidelines.audit, guidelines.reviewRevision, refs.pieces]);

  return { status, propose, wireframe, audit };
}
