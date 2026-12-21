import { z } from "zod";
import type { DraftSource } from "./profile-draft";
import {
  questionnaireTemplate,
  answerPresent,
  type QuestionnaireInstance,
} from "./questionnaire";
import { newId, type KnowledgeState, type MutationContext } from "./types";
import { versionChange } from "./state";

export const questions = questionnaireTemplate.sections.flatMap(
  (s) => s.questions,
);
export const questionCatalog = questions
  .filter((q) => q.id !== "materials.8")
  .map((q) => ({
    id: q.id,
    question:
      q.id === "companyProfile.location" ? "¿Dónde opera la empresa?" : q.label,
  }));
const required = z.string().trim().min(1).max(900);
const detail = z.string().trim().max(900);
const proof = { source: required, quote: z.string().trim().min(4).max(600) };
export const campaignSchema = z.object({
  answers: z
    .array(
      z.object({
        ...proof,
        questionId: z.enum(questionCatalog.map((q) => q.id)),
        value: required,
      }),
    )
    .max(36),
  discovery: z
    .object({
      ...proof,
      business: required,
      offer: detail,
      audience: detail,
      obstacle: detail,
      opportunity: detail,
    })
    .nullable(),
  benchmark: z
    .array(
      z.object({
        ...proof,
        brand: required,
        practice: required,
        learning: required,
      }),
    )
    .max(4),
  plan: z
    .object({
      ...proof,
      positioning: required,
      objective: required,
      indicator: required,
      channel: required,
      action: required,
      tone: required,
    })
    .nullable(),
});
export type Campaign = z.infer<typeof campaignSchema>;
export type Chapter = "discovery" | "benchmark" | "plan";
export type SavedCampaign = {
  clientSlug: string;
  data: Campaign;
  at: string;
  labels: Record<string, string>;
  edited: Partial<Record<Chapter, boolean>>;
  applied: Partial<Record<Chapter, boolean>>;
  outdated?: boolean;
};
export const chapterTitles = {
  discovery: "Discovery",
  benchmark: "Benchmark",
  plan: "Plan de marketing",
};
export const chapters = Object.keys(chapterTitles) as Chapter[];
export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();

export function checkedCampaign(
  value: unknown,
  sources: Pick<DraftSource, "text" | "id">[],
  own: string,
) {
  const data = campaignSchema.parse(value);
  const keys = new Set<string>();
  for (const x of [
    ...data.answers,
    data.discovery,
    ...data.benchmark,
    data.plan,
  ]) {
    if (
      x &&
      !sources.some(
        (s) =>
          s.id === x.source &&
          s.text.replace(/\s+/g, " ").includes(x.quote.replace(/\s+/g, " ")),
      )
    )
      throw Error("EVIDENCE");
  }
  for (const a of data.answers) {
    if (keys.has(a.questionId)) throw Error("CONFLICT");
    keys.add(a.questionId);
  }
  const self = own.split("/").concat(own).map(normalize);
  const seen = new Set<string>();
  for (const b of data.benchmark) {
    const name = normalize(b.brand);
    if (
      !name ||
      self.includes(name) ||
      seen.has(name) ||
      !(" " + normalize(b.quote) + " ").includes(" " + name + " ")
    )
      throw Error("COMPETITOR");
    seen.add(name);
  }
  if (
    !data.answers.length &&
    !data.discovery &&
    !data.benchmark.length &&
    !data.plan
  )
    throw Error("EMPTY");
  return data;
}

const aliases: Record<string, string> = {
  nombre: "companyProfile.name",
  empresa: "companyProfile.name",
  "nombre comercial": "companyProfile.name",
  "razon social": "companyProfile.legalName",
  descripcion: "companyProfile.definition",
  "descripcion de la empresa": "companyProfile.definition",
  "quienes somos": "companyProfile.definition",
  "tipo de empresa": "companyProfile.companyType",
  actividad: "companyProfile.activity",
  ubicacion: "companyProfile.location",
  sede: "companyProfile.location",
  cobertura: "companyProfile.coverage",
  "zona de cobertura": "companyProfile.coverage",
  "zonas de entrega": "companyProfile.coverage",
  lema: "companyProfile.tagline",
  eslogan: "companyProfile.tagline",
  slogan: "companyProfile.tagline",
  "frase de marca": "companyProfile.tagline",
  "clientes ideales": "targetSegments.records",
  "publico objetivo": "targetSegments.records",
  "ticket promedio": "salesProcess.averageTicket",
  "proceso comercial": "stages.records",
  productos: "offerings.records",
  servicios: "offerings.records",
  "productos y servicios": "offerings.records",
  "sitio web": "materials.0",
  web: "materials.0",
  redes: "materials.1",
  "redes sociales": "materials.1",
  "tiempo de venta": "salesProcess.cycleDuration",
  recompra: "salesProcess.repurchase",
  objeciones: "salesProcess.observations",
};
const names = new Map([
  ...questionCatalog.map((q) => [normalize(q.question), q.id] as const),
  ...Object.entries(aliases),
]);
// Carga sin proveedor. Solo se reconocen rótulos o preguntas explícitas.
export function explicitAnswers(sources: DraftSource[]) {
  const answers = new Map<string, Campaign["answers"][number]>(),
    conflicts = new Set<string>();
  for (const s of sources) {
    if (!s.id.startsWith("source-")) continue;
    const lines = s.text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const pair = line.match(
        /^(.{2,115}?)\s*(?:[:：\t|;]|\?\s+|\s[-–—]\s)\s*(.+)$/,
      );
      const id = names.get(normalize(pair?.[1] ?? line));
      if (!id) continue;
      const v = (
        pair?.[2] ??
        (line.endsWith("?") || line.endsWith(":") ? lines[i + 1] : "")
      )?.trim();
      if (
        !v ||
        v.length > 900 ||
        names.has(normalize(v)) ||
        /^(sin datos|pendiente|por definir|n\/a|[-–])$/i.test(v)
      )
        continue;
      const found = answers.get(id);
      if (found && normalize(found.value) !== normalize(v)) conflicts.add(id);
      else
        answers.set(id, {
          questionId: id,
          value: v,
          source: s.id,
          quote: pair ? line : line + "\n" + v,
        });
    }
  }
  return {
    answers: Array.from(answers.values()).filter(
      (a) => !conflicts.has(a.questionId),
    ),
    conflicts,
  };
}
export function fillAnswers(
  k: KnowledgeState,
  values: Campaign["answers"],
  sources: DraftSource[],
  ctx: MutationContext,
  ai: boolean,
) {
  const responses = { ...k.questionnaire.responses };
  let added = 0;
  for (const a of values) {
    const r = responses[a.questionId],
      s = sources.find((t) => t.id === a.source);
    if (
      !s ||
      !questionCatalog.some((q) => q.id === a.questionId) ||
      (r &&
        (answerPresent(r.value) ||
          r.permission === "confidential" ||
          r.status === "validated" ||
          (r.origin === "manual" && r.updatedAt)))
    )
      continue;
    const ref = k.sources.find(
      (doc) => s.id === "source-" + doc.id && doc.clientSlug === k.clientSlug,
    );
    responses[a.questionId] = {
      questionId: a.questionId,
      origin: "source",
      sourceId: ref?.id,
      sourceIds: ref ? [ref.id] : [],
      value: a.value,
      sourceReference: s.label,
      excerpt: a.quote,
      extractedBy: ai ? "claude" : "document",
      permission: "pending",
      status: "answered",
      clarification: "",
      updatedAt: ctx.at,
      updatedBy: ctx.actor,
    };
    added++;
  }
  if (!added) return k;
  return {
    ...k,
    questionnaire: { ...k.questionnaire, responses },
    strategyDraft: k.strategyDraft
      ? { ...k.strategyDraft, outdated: true }
      : undefined,
    audit: [
      ...k.audit,
      {
        id: newId(),
        actor: ctx.actor,
        at: ctx.at,
        action:
          added +
          " respuestas en borrador desde " +
          (ai ? "Claude" : "documentos"),
      },
    ],
  };
}
export function ingestLabeled(k: KnowledgeState, ctx: MutationContext) {
  const texts = k.sources
    .filter(
      (x) =>
        x.clientSlug === k.clientSlug &&
        !x.demo &&
        !!x.intake &&
        x.status !== "failed" &&
        x.rawText.trim(),
    )
    .map((x) => ({ id: "source-" + x.id, text: x.rawText, label: x.title }));
  return fillAnswers(k, explicitAnswers(texts).answers, texts, ctx, false);
}
export function startStrategy(
  k: KnowledgeState,
  data: Campaign,
  sources: DraftSource[],
  ctx: MutationContext,
  own: string,
) {
  const checked = checkedCampaign(data, sources, own);
  const updated = fillAnswers(k, checked.answers, sources, ctx, true);
  const draft: SavedCampaign = {
    clientSlug: k.clientSlug,
    data: checked,
    at: ctx.at,
    applied: {},
    edited: {},
    labels: Object.fromEntries(sources.map((s) => [s.id, s.label])),
  };
  return {
    ...versionChange(
      updated,
      "strategy",
      "analysis",
      k.strategyDraft,
      draft,
      ctx,
    ),
    strategyDraft: draft,
  };
}
export function editStrategy(
  k: KnowledgeState,
  part: Chapter,
  data: Campaign,
  ctx: MutationContext,
) {
  const draft = k.strategyDraft;
  if (!draft || draft.applied[part])
    throw Error("Revisá la última versión del documento.");
  const next = {
    ...draft,
    data: campaignSchema.parse({ ...draft.data, [part]: data[part] }),
    edited: { ...draft.edited, [part]: true },
  };
  return {
    ...versionChange(
      k,
      "strategy",
      part,
      draft.data[part],
      next.data[part],
      ctx,
    ),
    strategyDraft: next,
  };
}
export function questionState(responses: QuestionnaireInstance["responses"]) {
  const done = questions.filter(
    (q) => responses[q.id] && answerPresent(responses[q.id].value),
  );
  return {
    done,
    missing: questions.filter((q) => !done.includes(q)),
    collected: done.filter((q) => responses[q.id].origin === "source").length,
  };
}
