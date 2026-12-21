import { fields } from "../discovery/schema";
import { newEntity } from "../discovery/model";
import { contentState } from "../modules/content-workflow";
import type { ModuleRecord } from "../modules/types";
import { newSource } from "./sources";
import { questionnaireTemplate } from "./questionnaire";
import { addProposals, newProposal } from "./proposals";
import { newId, type KnowledgeState, type MutationContext } from "./types";

export type DraftSource = { id: string; label: string; text: string };
export const targets = [
  ...(["companyProfile", "salesProcess"] as const).flatMap((section) =>
    fields[section].map((field) => ({
      id: section + "." + field.key,
      label: field.label,
    })),
  ),
  { id: "offerings", label: "Producto o servicio, uno por propuesta" },
  { id: "businessUnits", label: "Unidad de negocio" },
  { id: "targetSegments", label: "Segmento de clientes" },
];
export type Suggestion = {
  target: string;
  value: string;
  description: string;
  source: string;
  quote: string;
};

export function availableSources(
  slug: string,
  k: KnowledgeState | undefined,
  pieces: ModuleRecord[],
): DraftSource[] {
  if (k && k.clientSlug !== slug) throw Error("SCOPE");
  const result: DraftSource[] = [];
  const answers = questionnaireTemplate.sections
    .flatMap((s) => s.questions)
    .flatMap((q) => {
      const r = k?.questionnaire.responses[q.id];
      if (
        !r ||
        r.demo ||
        r.permission === "confidential" ||
        !["answered", "validated"].includes(r.status) ||
        q.sectionId === "materials" ||
        typeof r.value !== "string" ||
        !r.value.trim()
      )
        return [];
      return [q.label + "\n" + r.value.trim()];
    });
  if (answers.length)
    result.push({
      id: "answers",
      label: "Respuestas del cuestionario (" + answers.length + ")",
      text: answers.join("\n\n"),
    });
  for (const s of k?.sources ?? []) {
    if (
      s.clientSlug !== slug ||
      s.demo ||
      s.type === "questionnaire" ||
      s.metadata.draftEvidence ||
      s.status === "failed" ||
      !s.rawText.trim()
    )
      continue;
    result.push({
      id: "source-" + s.id,
      label: s.title,
      text: s.rawText.trim(),
    });
  }
  for (const p of pieces) {
    if (
      p.client !== slug ||
      p.module !== "contenidos" ||
      p.collection !== "piezas" ||
      p.source === "demo" ||
      !["Aprobado", "Programado", "Publicada"].includes(contentState(p))
    )
      continue;
    const text = [p.values.titulo, p.values.copy, p.values.copysPorCanal]
      .filter(Boolean)
      .join("\n")
      .trim();
    if (text)
      result.push({
        id: "piece-" + p.id,
        label: "Contenido · " + (p.values.titulo || p.id),
        text,
      });
  }
  return result;
}

// Suggestions are ordinary pending proposals. Preserve the actual evidence they
// were based on, even if a source document or a response changes later.
export function stageSuggestions(
  k: KnowledgeState,
  items: Suggestion[],
  sources: DraftSource[],
  ctx: MutationContext,
) {
  const next = { ...k, sources: [...k.sources] };
  const proposals = items.map((item) => {
    const input = sources.find((s) => s.id === item.source);
    if (
      !input ||
      !input.text.includes(item.quote) ||
      !targets.some((t) => t.id === item.target)
    )
      throw Error("La fuente cambió. Volvé a analizarla.");
    let evidence = next.sources.find(
      (s) => s.metadata.draftEvidence === input.id && s.rawText === item.quote,
    );
    if (!evidence) {
      evidence = {
        ...newSource(k.clientSlug, ctx),
        title: "Evidencia · " + input.label,
        visibility: "managers",
        metadata: { draftEvidence: input.id },
        rawText: item.quote,
        status: "processed",
      };
      next.sources.push(evidence);
    }
    const [section, field] = item.target.split(".");
    const entity =
      section === "offerings" ||
      section === "businessUnits" ||
      section === "targetSegments"
        ? section
        : null;
    const id = newId();
    const proposal = entity
      ? newProposal(
          next,
          evidence.id,
          entity,
          "",
          {
            ...newEntity(entity, id),
            name: item.value,
            description: item.description,
            owner: ctx.actor,
          },
          item.quote,
          ctx,
          id,
          "discovery",
          "create",
        )
      : newProposal(
          next,
          evidence.id,
          section,
          field,
          item.value,
          item.quote,
          ctx,
        );
    return {
      ...proposal,
      explanation:
        "Propuesta de Claude basada en " +
        input.label +
        ". Revisá la evidencia antes de aprobar.",
    };
  });
  const updated = addProposals(
    next,
    proposals.filter(
      (p) =>
        p.previousValue !== p.proposedValue &&
        !next.proposals.some(
          (other) =>
            other.status === "pending" &&
            other.targetSection === p.targetSection &&
            other.targetFieldPath === p.targetFieldPath &&
            JSON.stringify(other.proposedValue) ===
              JSON.stringify(p.proposedValue),
        ),
    ),
  );
  if (updated.proposals.length === k.proposals.length) return k;
  return {
    ...updated,
    audit: [
      ...updated.audit,
      {
        id: newId(),
        actor: ctx.actor,
        at: ctx.at,
        action:
          "Ficha con IA · " +
          (updated.proposals.length - k.proposals.length) +
          " propuestas para revisar",
      },
    ],
  };
}

// Los datos completados desde otras fuentes no vuelven a salir mezclados con
// respuestas manuales. Cada material debe seleccionarse por separado.
export function strategySources(slug:string,k:KnowledgeState|undefined,pieces:ModuleRecord[]){
 if(!k)return availableSources(slug,k,pieces);
 const responses=Object.fromEntries(Object.entries(k.questionnaire.responses).filter(([,r])=>r.origin!=="source"&&!r.demo&&!r.clarification));
 return availableSources(slug,{...k,questionnaire:{...k.questionnaire,responses}},pieces);
}
