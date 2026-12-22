"use client";
import {editorialPlan, editorialRevision} from "./editorial-plan";
import { sharedOpen, sharedEditorial, sharedManager } from "../shared-cache";

/* Lineamientos de Contenidos del cliente abierto: documento editable, valores vigentes con su
 * origen, responsables por etapa y aprendizajes. Todo queda en este navegador (persistencia de la
 * preview) con revisión, usuario y fecha. */
import { useMemo } from "react";
import { canEditService } from "../director-data";
import { glossaryOf } from "../knowledge/profile-model";
import type { KnowledgeState } from "../knowledge/types";
import { useKnowledge } from "../knowledge/use-knowledge";
import { useLocalStorageState } from "../local-persistence";
import type { OsClient } from "../os-data";
import { useOsStore } from "../os-store";
import { previewActor } from "../preview-roles";
import type { AuditGuidelines } from "./content-audit";
import { CONTENT_DEMO_GUIDELINES } from "./content-demo";
import { approvedLearnings, canDecideLearnings, decideLearning, effectiveGuidelines, EMPTY_GUIDELINES, GUIDELINE_FIELD_LABEL, GUIDELINES_KEY, LEARNINGS_KEY, lines, stageAssignments, stageOwnerValues, updateGuidelines, type ContentGuidelinesDoc, type ContentLearning, type GuidelineFallback, type GuidelinesUpdate, type LearningStatus } from "./content-guidelines-model";

/* Notas editoriales que se guardaban antes en la pestaña de lineamientos (se conservan y se leen). */
type LegacyNotes = { values: Record<string, string>; history: { at: string; actor: string; text: string }[] };
const LEGACY_EMPTY: LegacyNotes = { values: {}, history: [] };
const legacyKey = (slug: string) => `client:${slug}:service-guidelines:contenidos`;
export const EDITORIAL_FIELDS = [
  ["objetivos", "Objetivos"], ["estrategia", "Estrategia"], ["tono", "Tono y estilo"], ["canales", "Canales"], ["frecuencia", "Frecuencia"], ["formatos", "Formatos"],
  ["dos", "Do's"], ["donts", "Don'ts"], ["kpis", "KPIs"], ["restricciones", "Restricciones"], ["referencias", "Referencias"],
] as const;
export function useContentGuidelines(client: OsClient) {
  const [saved] = useLocalStorageState<LegacyNotes>(legacyKey(client.slug), LEGACY_EMPTY);
  const own = EDITORIAL_FIELDS.some(([id]) => saved.values?.[id]);
  const demo = sharedOpen()?undefined:CONTENT_DEMO_GUIDELINES[client.slug];
  return { values: own ? saved.values : demo || saved.values || {}, demo: !own && Boolean(demo), own, saved };
}

export type ContentRule = { id: string; type: "Siempre" | "Nunca"; rule: string; basis: string; examples: string; status: string };
export function contentRules(k: KnowledgeState): ContentRule[] {
  return (k.plan.modules.contenidos || []).filter((item) => item.section === "contentRules").map((item): ContentRule => ({
    id: item.id, type: item.values.type === "Nunca" ? "Nunca" : "Siempre", rule: String(item.values.rule || ""), basis: String(item.values.basis || ""), examples: String(item.values.examples || ""), status: item.status,
  })).filter((item) => item.rule.trim());
}

const VALUE_EDITORS = ["admin", "pm"];
export function useContentGuidelinesDoc(client: OsClient) {
  const store = useOsStore();
  const { role, notify } = store;
  const [doc, setDoc, hydrated] = useLocalStorageState<ContentGuidelinesDoc>(GUIDELINES_KEY(client.slug), EMPTY_GUIDELINES);
  const [learnings, setLearnings] = useLocalStorageState<ContentLearning[]>(LEARNINGS_KEY(client.slug), []);
  const { k } = useKnowledge(client);
  const notes = useContentGuidelines(client);
  const editable = canEditService(role, client.slug, "contenidos");
  const safeDoc: ContentGuidelinesDoc = useMemo(() => doc && typeof doc === "object" && doc.values ? { ...EMPTY_GUIDELINES, ...doc } : EMPTY_GUIDELINES, [doc]);

  const derived = useMemo(() => {
    const plan=sharedEditorial(client.slug)??editorialPlan(sharedManager(client.slug)===false?undefined:k,client.slug,!sharedOpen());
    const rules=plan.rules;
    const glossary={...glossaryOf(k),...plan.glossary};
    const origin = notes.demo ? "demo" as const : "notas" as const;
    const note = (key: string): GuidelineFallback | undefined => notes.values[key]?.trim() ? { value: notes.values[key], origin } : undefined;
    const siempre = rules.filter((rule) => rule.type === "Siempre").map((rule) => rule.rule).join("\n");
    const fallbacks: Partial<Record<string, GuidelineFallback>> = {
      communicationGoals: note("objetivos"),
      tone: glossary.tone?{value:glossary.tone,origin:"ficha"}:note("tono"),
      writingRules: siempre ? { value: siempre, origin: "plan" } : note("dos"),
      avoidExpressions: note("donts"),
      visualReferences: note("referencias"),
      processNotes: note("restricciones"),
    };
    const effective = effectiveGuidelines(safeDoc, fallbacks);
    for(const [key,value] of Object.entries(plan.values))effective[key]={value,origin:"plan"};
    const team = client.team;
    const defaults = {
      content: team.find((member) => /Contenido/.test(member.role))?.name || "",
      pm: client.owner || "",
      designer: team.find((member) => /Diseño/.test(member.role))?.name || "",
      client: `Cliente · ${client.name}`,
    };
    const assignments = stageAssignments(safeDoc, defaults);
    const value = (key: string) => effective[key]?.value || "";
    const audit: AuditGuidelines = {
      forbiddenWords: lines(value("forbiddenWords")), avoidExpressions: lines(value("avoidExpressions")), allowedWords: lines(value("allowedWords")), writingRules: lines(value("writingRules")),
      fichaAvoid: glossary.avoid, fichaUse: glossary.use,
      donts: rules.filter((rule) => rule.type === "Nunca").map((rule) => ({ text: rule.rule, examples: rule.examples, source: "plan" as const })),
    };
    return { plan, effective, assignments, audit, glossary, rules, defaults };
  }, [k, notes.demo, notes.values, safeDoc, client]);

  /** Valores vigentes en texto plano (lo que recibe la IA y lo que se muestra). */
  const values = useMemo(() => Object.fromEntries(Object.entries(derived.effective).map(([key, item]) => [key, item.value])), [derived.effective]);
  const canEditValues = editable && sharedManager(client.slug)!==false && VALUE_EDITORS.includes(role);
  const canEditStages = canEditValues && (role === "admin" || role === "pm");
  const canDecide = canEditValues && canDecideLearnings(role);

  function save(update: GuidelinesUpdate, note?: string) {
    try {
      if (!hydrated || !store.localHydrated) throw new Error("Esperá a que termine de cargar la cuenta.");
      if (update.values && !canEditValues) throw new Error("Tu rol no puede editar los lineamientos de esta cuenta.");
      if (update.stages && !canEditStages) throw new Error("Solo un PM o un administrador define responsables y validadores.");
      const next = updateGuidelines(safeDoc, update, previewActor(role), new Date().toISOString(), note);
      if (next === safeDoc) { notify("No hubo cambios para guardar."); return true; }
      setDoc(next);
      notify(sharedOpen() ? "Sincronizando lineamientos…" : `Lineamientos guardados · revisión ${next.revision}`, "success");
      return true;
    } catch (error) { notify(error instanceof Error ? error.message : "No se pudieron guardar los lineamientos.", "error"); return false; }
  }
  function addLearning(entry: Omit<ContentLearning, "id" | "at" | "actor" | "status">) {
    if (!editable) return false;
    const at = new Date().toISOString();
    setLearnings((list) => [{ ...entry, id: `APR-${Date.now().toString(36).toUpperCase()}-${(list || []).length}`, at, actor: previewActor(role), status: "pendiente" as const }, ...(list || [])].slice(0, 300));
    return true;
  }
  function decide(id: string, status: Exclude<LearningStatus, "pendiente" | "aplicado">, note = "") {
    try {
      setLearnings((list) => decideLearning(list || [], id, status, previewActor(role), role, new Date().toISOString(), note));
      notify(status === "aprobado" ? "Aprendizaje aprobado: la IA lo usará como contexto" : "Aprendizaje descartado", "success");
      return true;
    } catch (error) { notify(error instanceof Error ? error.message : "No se pudo registrar la decisión.", "error"); return false; }
  }
  /** Un PM o admin aplica un cambio de lineamientos aprobado: agrega el texto al campo elegido. */
  function applyLearning(id: string, field: string) {
    try {
      const item = (learnings || []).find((entry) => entry.id === id);
      if (!item) throw new Error("El aprendizaje ya no existe.");
      if (!(field in GUIDELINE_FIELD_LABEL)) throw new Error("Elegí un campo de los lineamientos.");
      if (!canDecide) throw new Error("Solo un PM o un administrador aplica cambios a los lineamientos.");
      if(derived.plan.values[field])throw new Error("Este campo se modifica en la decisión validada del plan.");
      const current = safeDoc.values[field] || values[field] || "";
      const next = updateGuidelines(safeDoc, { values: { [field]: [current, item.text].filter(Boolean).join("\n") } }, previewActor(role), new Date().toISOString(), `Aplicó el aprendizaje ${item.id} en ${GUIDELINE_FIELD_LABEL[field]}`);
      setDoc(next);
      setLearnings((list) => decideLearning(list || [], id, "aplicado", previewActor(role), role, new Date().toISOString(), "", next.revision));
      notify(`Lineamientos actualizados · revisión ${next.revision}`, "success");
      return true;
    } catch (error) { notify(error instanceof Error ? error.message : "No se pudo aplicar el cambio.", "error"); return false; }
  }

  return {
    // El plan toma el público de los ejes si no se validó en Posicionamiento.
    audienceFromAxes: Boolean(derived.plan.values.audience) && !(k.plan.modules.estrategia ?? []).some(item =>
      item.section === "positioning" && item.status === "Validado" && (!sharedOpen() || !item.demo)
      && typeof item.values.audience === "string" && item.values.audience.trim()),
    hydrated, plan:derived.plan, reviewRevision:editorialRevision(safeDoc.revision,derived.plan), doc: safeDoc, values, effective: derived.effective, assignments: derived.assignments, audit: derived.audit, glossary: derived.glossary, planRules: derived.rules,
    ownerValues: () => stageOwnerValues(derived.assignments),
    learnings: learnings || [], approved: approvedLearnings(learnings || []),
    canEditValues, canEditStages, canDecide, save, addLearning, decide, applyLearning, legacyNotes: notes,
  };
}
export type ContentGuidelinesApi = ReturnType<typeof useContentGuidelinesDoc>;
