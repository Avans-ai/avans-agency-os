/* IA de Contenidos · pedido, validación y aislamiento por cliente (sin dependencias de navegador).
 * Todo el contexto viaja rotulado con el cliente; un pedido que mezcla cuentas se rechaza. */
import { z } from "zod";
import { LAYOUTS,MOTIFS,compositionProperties } from "../../app/v2/os/modules/sketch-layout";
import { AUDIT_CATEGORIES } from "../../app/v2/os/modules/content-audit";

export const CONTENT_AI_ACTIONS = ["copy", "improve", "variants", "tone", "wireframe", "audit"] as const;
export type ContentAiAction = typeof CONTENT_AI_ACTIONS[number];
export const ACTION_LABEL: Record<ContentAiAction, string> = {
  copy: "Generar copy", improve: "Mejorar con IA", variants: "Alternativas de título y copy", tone: "Ajustar tono", wireframe: "Boceto con IA", audit: "Auditoría con IA",
};

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const text = (max: number) => z.string().max(max);
export const contentAiRequestSchema = z.object({
  clientSlug: slug,
  clientName: text(120),
  piece: z.object({
    id: text(80), clientSlug: slug, fingerprint:text(16).optional(), title: text(200), axis: text(200), idea: text(1500), copy: text(5000),
    channels: z.array(text(30)).max(9), formats: z.record(z.string().max(30), text(40)),
    copies: z.record(z.string().max(30), text(5000)).optional(),
    reference: text(500).optional(), state: text(80), version: text(40),
  }),
  guidelines: z.object({ clientSlug: slug, revision: z.number().int().min(0).max(2_147_483_647), values: z.record(z.string().max(40), text(4000)) }),
  glossary: z.object({ use: z.array(text(80)).max(80), avoid: z.array(text(80)).max(80) }).default({ use: [], avoid: [] }),
  donts: z.array(z.object({ text: text(400), examples: text(400).optional() })).max(40).default([]),
  axes: z.array(z.object({ clientSlug: slug, id: text(80), name: text(160), description: text(600) })).max(30).default([]),
  learnings: z.array(z.object({ clientSlug: slug, kind: text(40), text: text(600) })).max(30).default([]),
  peers: z.array(z.object({ clientSlug: slug, id: text(80), title: text(200), copy: text(1200) })).max(40).default([]),
  documents: z.array(z.object({ clientSlug: slug, title: text(200), summary: text(800) })).max(20).default([]),
  options: z.object({
    tone: text(120).optional(), instruction: text(600).optional(), channel: text(30).optional(), format: text(40).optional(),
    frames: z.array(z.object({title:text(120),text:text(400),visual:text(300),duration:text(20),layout:z.enum(LAYOUTS),motif:z.enum(MOTIFS)}).strict()).max(20).optional(),
    findings: z.array(z.object({ element: text(300), rule: text(400), reason: text(600), recommendation: text(600) })).max(20).optional(),
  }).default({}),
});
export type ContentAiRequest = z.infer<typeof contentAiRequestSchema>;

export class ContentAiInputError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
/** Valida forma, tamaño y que todo el contexto pertenezca al mismo cliente. */
export function validateContentAiRequest(action: string, body: unknown): { action: ContentAiAction; input: ContentAiRequest } {
  if (!(CONTENT_AI_ACTIONS as readonly string[]).includes(action)) throw new ContentAiInputError("UNKNOWN_ACTION", "Acción de IA desconocida.");
  const parsed = contentAiRequestSchema.safeParse(body);
  if (!parsed.success) throw new ContentAiInputError("INVALID_REQUEST", "El pedido no tiene el formato esperado o excede los tamaños permitidos.");
  const input = parsed.data;
  if (Object.keys(input.piece.copies || {}).some((channel) => !input.piece.channels.includes(channel))) {
    throw new ContentAiInputError("INVALID_REQUEST", "Los textos deben corresponder a los canales de la pieza.");
  }
  const slugs = [input.piece.clientSlug, input.guidelines.clientSlug, ...input.axes.map((item) => item.clientSlug), ...input.learnings.map((item) => item.clientSlug), ...input.peers.map((item) => item.clientSlug), ...input.documents.map((item) => item.clientSlug)];
  if (slugs.some((item) => item !== input.clientSlug)) throw new ContentAiInputError("CLIENT_MISMATCH", "El contexto incluye datos de otro cliente. No se envió nada al proveedor.");
  if (input.peers.some((peer) => peer.id === input.piece.id)) input.peers = input.peers.filter((peer) => peer.id !== input.piece.id);
  if (action === "wireframe" && !(input.options.channel && input.options.format)) throw new ContentAiInputError("INVALID_REQUEST", "Indicá canal y formato del boceto.");
  if (["improve", "variants", "tone"].includes(action) && !input.piece.copy.trim() && !input.piece.idea.trim()) throw new ContentAiInputError("EMPTY_CONTENT", "Escribí al menos la idea o un copy para trabajar con la IA.");
  return { action: action as ContentAiAction, input };
}

/* ───────── Salidas estructuradas (JSON Schema estricto + validación zod) ───────── */
const proposal = { type: "object", additionalProperties: false, required: ["label", "headline", "copy", "explanation", "changes"], properties: {
  label: { type: "string" }, headline: { type: "string" }, copy: { type: "string" }, explanation: { type: "string" },
  changes: { type: "array", items: { type: "object", additionalProperties: false, required: ["what", "why", "rule"], properties: { what: { type: "string" }, why: { type: "string" }, rule: { type: "string" } } } },
} } as const;
export const PROPOSALS_SCHEMA = { type: "object", additionalProperties: false, required: ["proposals", "notes"], properties: { proposals: { type: "array", items: proposal }, notes: { type: "array", items: { type: "string" } } } } as const;
export const WIREFRAME_SCHEMA = { type: "object", additionalProperties: false, required: ["frames", "notes"], properties: {
  frames: { type: "array", items: { type: "object", additionalProperties: false, required: ["kind", "title", "text", "visual", "duration","layout","motif"], properties: {
    ...compositionProperties,
    kind: { type: "string", enum: ["imagen", "lamina", "pantalla", "escena"] }, title: { type: "string", description: "Hasta 70 caracteres" }, text: { type: "string", description: "Hasta 160 caracteres" }, visual: { type: "string", description: "Una frase de hasta 160 caracteres" }, duration: { type: "string" },
  } } },
  notes: { type: "string", description: "Una frase de hasta 250 caracteres" },
} } as const;
export const AUDIT_SCHEMA = { type: "object", additionalProperties: false, required: ["findings", "compliances", "summary"], properties: {
  findings: { type: "array", items: { type: "object", additionalProperties: false, required: ["severity", "category", "element", "field", "rule", "ruleSource", "reason", "recommendation"], properties: {
    severity: { type: "string", enum: ["info", "warning", "critical"] }, category: { type: "string", enum: [...AUDIT_CATEGORIES] },
    element: { type: "string" }, field: { type: "string", enum: ["titulo", "idea", "copy", "canales", "eje", "general"] },
    rule: { type: "string" }, ruleSource: { type: "string" }, reason: { type: "string" }, recommendation: { type: "string" },
  } } },
  compliances: { type: "array", items: { type: "string" } },
  summary: { type: "string" },
} } as const;

export const proposalsOutput = z.object({
  proposals: z.array(z.object({ label: text(120), headline: text(300), copy: text(5000), explanation: text(1500), changes: z.array(z.object({ what: text(400), why: text(600), rule: text(400) })).max(12) })).min(1).max(4),
  notes: z.array(text(400)).max(8),
});
export const wireframeOutput = z.object({
  frames: z.array(z.object({ layout:z.enum(LAYOUTS),motif:z.enum(MOTIFS),kind: z.enum(["imagen", "lamina", "pantalla", "escena"]), title: text(120), text: text(400), visual: text(300), duration: text(20) })).min(1).max(20),
  notes: text(800),
});
export const auditOutput = z.object({
  findings: z.array(z.object({ severity: z.enum(["info", "warning", "critical"]), category: z.enum(AUDIT_CATEGORIES), element: text(300), field: z.enum(["titulo", "idea", "copy", "canales", "eje", "general"]), rule: text(400), ruleSource: text(200), reason: text(800), recommendation: text(800) })).max(20),
  compliances: z.array(text(300)).max(12),
  summary: text(800),
});
export const OUTPUT: Record<ContentAiAction, { schema: Record<string, unknown>; tool: string; maxTokens: number; parse: (value: unknown) => unknown }> = {
  copy: { schema: PROPOSALS_SCHEMA as unknown as Record<string, unknown>, tool: "content_proposals", maxTokens: 1800, parse: (value) => proposalsOutput.parse(value) },
  improve: { schema: PROPOSALS_SCHEMA as unknown as Record<string, unknown>, tool: "content_proposals", maxTokens: 1800, parse: (value) => proposalsOutput.parse(value) },
  variants: { schema: PROPOSALS_SCHEMA as unknown as Record<string, unknown>, tool: "content_proposals", maxTokens: 2400, parse: (value) => proposalsOutput.parse(value) },
  tone: { schema: PROPOSALS_SCHEMA as unknown as Record<string, unknown>, tool: "content_proposals", maxTokens: 1500, parse: (value) => proposalsOutput.parse(value) },
  wireframe: { schema: WIREFRAME_SCHEMA as unknown as Record<string, unknown>, tool: "content_wireframe", maxTokens: 1800, parse: (value) => wireframeOutput.parse(value) },
  audit: { schema: AUDIT_SCHEMA as unknown as Record<string, unknown>, tool: "content_audit", maxTokens: 2200, parse: (value) => auditOutput.parse(value) },
};
