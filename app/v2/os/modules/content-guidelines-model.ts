/* Lineamientos de Contenidos (puro: sin React ni almacenamiento).
 * Configuración permanente de cada cliente: estrategia, identidad verbal, identidad visual y
 * operación (quién hace y quién valida cada etapa). Se guarda por cliente en este navegador:
 *   client:<slug>:content-guidelines:v2
 * Cuando un campo está vacío se usa el dato del Plan de Marketing, la Ficha o las notas
 * anteriores, siempre con su origen. Los cambios quedan con revisión, usuario y fecha, y la IA
 * nunca los modifica: un aprendizaje solo llega acá si una persona autorizada lo aplica. */
import { CONTENT_STAGES, type ContentStageId, type StageOwners } from "./content-workflow";

export const GUIDELINES_KEY = (slug: string) => `client:${slug}:content-guidelines:v2`;
export const LEARNINGS_KEY = (slug: string) => `client:${slug}:content-guidelines:learnings`;

export type GuidelineSectionId = "strategy" | "verbal" | "visual" | "operation";
export type GuidelineField = { key: string; label: string; hint?: string; list?: boolean };
export const GUIDELINE_SECTIONS: { id: GuidelineSectionId; label: string; description: string; fields: GuidelineField[] }[] = [
  { id: "strategy", label: "Estrategia", description: "Para qué comunicamos y a quién.", fields: [
    { key: "communicationGoals", label: "Objetivos de comunicación", hint: "Uno por línea." , list: true },
    { key: "commercialGoals", label: "Objetivos comerciales", hint: "Uno por línea.", list: true },
    { key: "audience", label: "Público objetivo" },
    { key: "pillars", label: "Pilares de contenido", hint: "Uno por línea. Los ejes temáticos se cargan abajo.", list: true },
  ] },
  { id: "verbal", label: "Identidad verbal", description: "Cómo habla la marca. La revisión inteligente controla estas reglas.", fields: [
    { key: "tone", label: "Tono" },
    { key: "personality", label: "Personalidad" },
    { key: "writingRules", label: "Reglas de redacción", hint: "Una por línea.", list: true },
    { key: "glossary", label: "Glosario", hint: "Un término por línea: «término: significado».", list: true },
    { key: "allowedWords", label: "Palabras que usamos", hint: "Una por línea.", list: true },
    { key: "forbiddenWords", label: "Palabras prohibidas", hint: "Una por línea. Su uso es un incumplimiento crítico.", list: true },
    { key: "avoidExpressions", label: "Expresiones a evitar", hint: "Una por línea. Su uso genera una advertencia.", list: true },
  ] },
  { id: "visual", label: "Identidad visual", description: "Criterios que siguen el wireframe y el diseño.", fields: [
    { key: "visualCriteria", label: "Criterios visuales" },
    { key: "photoStyle", label: "Estilo fotográfico" },
    { key: "designCriteria", label: "Criterios de diseño" },
    { key: "visualReferences", label: "Referencias visuales", hint: "Una por línea; pueden ser enlaces.", list: true },
    { key: "documentation", label: "Documentación", hint: "Manual de marca, guías o enlaces a Archivos y documentos. Uno por línea.", list: true },
  ] },
  { id: "operation", label: "Operación", description: "Quién hace y quién valida cada etapa. Se aplica solo a cada contenido.", fields: [
    { key: "processNotes", label: "Notas del proceso de aprobación" },
  ] },
];
export const GUIDELINE_FIELD_LABEL: Record<string, string> = Object.fromEntries(GUIDELINE_SECTIONS.flatMap((section) => section.fields.map((field) => [field.key, field.label])));

export type StageConfig = { owner: string; validators: string };
export type GuidelinesHistoryEntry = { at: string; actor: string; revision: number; text: string; fields: string[] };
export type ContentGuidelinesDoc = {
  revision: number;
  updatedAt: string;
  updatedBy: string;
  values: Record<string, string>;
  stages: Partial<Record<ContentStageId, StageConfig>>;
  history: GuidelinesHistoryEntry[];
};
export const EMPTY_GUIDELINES: ContentGuidelinesDoc = { revision: 0, updatedAt: "", updatedBy: "", values: {}, stages: {}, history: [] };

export type GuidelineOrigin = "lineamientos" | "plan" | "ficha" | "notas" | "demo";
export const ORIGIN_LABEL: Record<GuidelineOrigin, string> = {
  lineamientos: "Lineamientos",
  plan: "Plan de Marketing",
  ficha: "Glosario de la Ficha",
  notas: "Notas anteriores de Contenidos",
  demo: "Dato de ejemplo",
};
export type EffectiveValue = { value: string; origin: GuidelineOrigin | null };
export type GuidelineFallback = { value: string; origin: Exclude<GuidelineOrigin, "lineamientos"> };

export function lines(value = "") {
  return value.split(/\n/).map((item) => item.replace(/^[-•·*]\s*/, "").trim()).filter(Boolean);
}

/** Valores vigentes: lo guardado en Lineamientos y, si falta, el dato de otra fuente con su origen. */
export function effectiveGuidelines(doc: ContentGuidelinesDoc, fallbacks: Partial<Record<string, GuidelineFallback>>) {
  const result: Record<string, EffectiveValue> = {};
  for (const field of GUIDELINE_SECTIONS.flatMap((section) => section.fields)) {
    const own = doc.values[field.key]?.trim();
    const fallback = fallbacks[field.key];
    result[field.key] = own ? { value: own, origin: "lineamientos" } : fallback?.value.trim() ? { value: fallback.value.trim(), origin: fallback.origin } : { value: "", origin: null };
  }
  return result;
}

export type GuidelinesUpdate = { values?: Record<string, string>; stages?: Partial<Record<ContentStageId, StageConfig>> };
/** Guarda un cambio de Lineamientos con revisión y detalle de lo que cambió. Solo personas con permiso. */
export function updateGuidelines(doc: ContentGuidelinesDoc, update: GuidelinesUpdate, actor: string, at: string, note?: string): ContentGuidelinesDoc {
  const values = { ...doc.values };
  const changed: string[] = [];
  for (const [key, raw] of Object.entries(update.values || {})) {
    if (!(key in GUIDELINE_FIELD_LABEL)) throw new Error(`«${key}» no es un campo de Lineamientos.`);
    const value = String(raw).slice(0, 4000).trim();
    if ((values[key] || "") !== value) { changed.push(GUIDELINE_FIELD_LABEL[key]); values[key] = value; }
  }
  const stages = { ...doc.stages };
  for (const [id, config] of Object.entries(update.stages || {}) as [ContentStageId, StageConfig][]) {
    const stage = CONTENT_STAGES.find((item) => item.id === id);
    if (!stage) throw new Error("Etapa desconocida.");
    const next = { owner: (config.owner || "").trim().slice(0, 120), validators: (config.validators || "").trim().slice(0, 400) };
    const before = stages[id] || { owner: "", validators: "" };
    if (before.owner !== next.owner || before.validators !== next.validators) { changed.push(`Etapa «${stage.label}»`); stages[id] = next; }
  }
  if (!changed.length) return doc;
  const revision = doc.revision + 1;
  return { revision, updatedAt: at, updatedBy: actor, values, stages, history: [{ at, actor, revision, text: note || `Actualizó ${changed.join(", ")}`, fields: changed }, ...doc.history].slice(0, 200) };
}

export type StageDefaults = { content: string; pm: string; designer: string; client: string };
/** Responsable de cada etapa: lo configurado en Operación o, si falta, la persona del equipo según su rol. */
export function stageAssignments(doc: ContentGuidelinesDoc, defaults: StageDefaults): Record<ContentStageId, { owner: string; validators: string[]; configured: boolean }> {
  return Object.fromEntries(CONTENT_STAGES.map((stage) => {
    const config = doc.stages[stage.id];
    const owner = config?.owner?.trim() || defaults[stage.role] || "";
    return [stage.id, { owner, validators: lines((config?.validators || "").replace(/,\s*/g, "\n")), configured: Boolean(config?.owner?.trim()) }];
  })) as Record<ContentStageId, { owner: string; validators: string[]; configured: boolean }>;
}
/** Valores que la pieza guarda con sus responsables (se recalculan al crear y en cada transición).
 * Solo se fijan las etapas configuradas en Lineamientos; el resto sigue el equipo de la cuenta. */
export function stageOwnerValues(assignments: ReturnType<typeof stageAssignments>) {
  const configured = Object.entries(assignments).filter(([, item]) => item.configured && item.owner);
  const owners: StageOwners = Object.fromEntries(configured.map(([id, item]) => [id, item.owner]));
  const values: Record<string, string> = { stageOwners: JSON.stringify(owners) };
  if (owners.redaccion) values.responsable = owners.redaccion;
  if (owners["revision-interna"]) values.revisor = owners["revision-interna"];
  if (owners.diseno) values.disenador = owners.diseno;
  if (owners.cliente) values.clienteResponsable = owners.cliente.replace(/^Cliente · /, "");
  return values;
}

/* ───────── Aprendizajes controlados ─────────
 * Al resolver una observación, la persona indica si fue una corrección puntual, un aprendizaje
 * recurrente o un pedido de cambio de lineamientos. Los dos últimos quedan pendientes de revisión;
 * nada cambia los lineamientos sin la aprobación de un PM o administrador. */
export type LearningKind = "puntual" | "recurrente" | "lineamiento";
export const LEARNING_LABEL: Record<LearningKind, string> = { puntual: "Corrección puntual", recurrente: "Aprendizaje recurrente", lineamiento: "Cambio de lineamientos" };
export type LearningStatus = "pendiente" | "aprobado" | "descartado" | "aplicado";
export type ContentLearning = {
  id: string; at: string; actor: string; kind: Exclude<LearningKind, "puntual">; text: string; rule?: string; field?: string;
  contentId?: string; contentTitle?: string; auditId?: string; findingId?: string;
  status: LearningStatus; decidedAt?: string; decidedBy?: string; decisionNote?: string; appliedRevision?: number;
};
export function canDecideLearnings(role: string) {
  return role === "admin" || role === "pm";
}
export function decideLearning(list: ContentLearning[], id: string, status: Exclude<LearningStatus, "pendiente">, actor: string, role: string, at: string, note = "", appliedRevision?: number): ContentLearning[] {
  if (!canDecideLearnings(role)) throw new Error("Solo un PM o un administrador decide sobre aprendizajes y cambios de lineamientos.");
  const item = list.find((entry) => entry.id === id);
  if (!item) throw new Error("El aprendizaje ya no existe.");
  if (status === "aplicado" && item.kind !== "lineamiento") throw new Error("Solo un cambio de lineamientos se aplica a los lineamientos.");
  if (item.status !== "pendiente" && !(status === "aplicado" && item.status === "aprobado")) throw new Error("Este aprendizaje ya tiene una decisión.");
  return list.map((entry) => entry.id === id ? { ...entry, status, decidedAt: at, decidedBy: actor, decisionNote: note.trim() || entry.decisionNote, ...(appliedRevision ? { appliedRevision } : {}) } : entry);
}
/** Aprendizajes aprobados que la IA puede usar como contexto del cliente. */
export function approvedLearnings(list: ContentLearning[]) {
  return list.filter((item) => item.status === "aprobado" || item.status === "aplicado");
}
