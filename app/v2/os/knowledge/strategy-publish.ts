import { newEntity, putEntity } from "../discovery/model";
import { fields } from "../discovery/schema";
import { discoveryOf, replaceDiscovery, versionChange } from "./state";
import { newBrand, newItem, saveBrand, externalBrands } from "./benchmark";
import { saveBenchmarkItem, savePlanItem } from "./mutations";
import { normalize, type Chapter } from "./strategy";
import { newSource } from "./sources";
import type { KnowledgeState, MutationContext } from "./types";

// Cada capítulo se incorpora una vez. Los documentos posteriores se trabajan
// con los editores del módulo y nunca cambian de estado a Validado por IA.
export function incorporate(
  k: KnowledgeState,
  section: Chapter,
  ctx: MutationContext,
) {
  const draft = k.strategyDraft;
  if (!draft || draft.clientSlug !== k.clientSlug || draft.applied[section])
    throw Error("Este informe no está pendiente.");
  const { discovery, plan, benchmark } = draft.data;
  let next = k;
  function evidence(x: { source: string; quote: string }) {
    const direct = next.sources.find(
      (s) =>
        "source-" + s.id === x.source &&
        s.rawText.replace(/\s+/g, " ").includes(x.quote.replace(/\s+/g, " ")),
    );
    if (direct) return direct.id;
    const prior = next.sources.find(
      (s) => s.metadata.draftEvidence === x.source && s.rawText === x.quote,
    );
    if (prior) return prior.id;
    const source = {
      ...newSource(k.clientSlug, ctx),
      rawText: x.quote,
      title: "Evidencia · " + (draft!.labels[x.source] || "Ficha"),
      metadata: { draftEvidence: x.source },
      visibility: "managers" as const,
      status: "processed" as const,
    };
    next = { ...next, sources: [...next.sources, source] };
    return source.id;
  }
  const stamp = {
    owner: ctx.actor,
    updatedAt: ctx.at,
    updatedBy: ctx.actor,
    demo: false,
  };
  if (section === "discovery" && discovery) {
    const source = evidence(discovery);
    const selected = draft.data.answers.filter((x) =>
      /^(companyProfile|salesProcess)\./.test(x.questionId),
    );
    const refs = selected.map((x) => evidence(x));
    let d = discoveryOf(next);
    for (const kind of ["companyProfile", "salesProcess"] as const) {
      const prev = d[kind];
      if (prev.status === "Validado") continue;
      const changes: Record<string, string> = {};
      const ids = new Set(prev.sourceIds);
      for (const f of fields[kind]) {
        const id = kind + "." + f.key;
        const index = selected.findIndex((a) => a.questionId === id);
        const latest = k.questionnaire.responses[id];
        if (latest?.permission === "confidential") continue;
        const corrected = latest?.origin === "manual" && !!latest.updatedAt;
        const text =
          f.key === "definition"
            ? discovery.business
            : index < 0
              ? ""
              : corrected
                ? typeof latest.value === "string"
                  ? latest.value
                  : ""
                : selected[index].value;
        if (text && !(prev as unknown as Record<string, unknown>)[f.key]) {
          changes[f.key] = text;
          if (!corrected)
            ids.add(f.key === "definition" ? source : refs[index]);
        }
      }
      if (kind === "companyProfile" && discovery.opportunity && !prev.notes)
        changes.notes = "Oportunidad a explorar · " + discovery.opportunity;
      if (
        kind === "salesProcess" &&
        discovery.obstacle &&
        !d.salesProcess.observations
      )
        changes.observations = discovery.obstacle;
      if (Object.keys(changes).length) {
        ids.add(source);
        d = putEntity(d, kind, {
          ...prev,
          ...changes,
          owner: prev.owner || ctx.actor,
          updatedAt: ctx.at,
          updatedBy: ctx.actor,
          sourceIds: [...ids],
          evidence: prev.evidence || discovery.quote,
          status: "Borrador",
        });
      }
    }
    for (const kind of ["offerings", "targetSegments"] as const) {
      const name = kind === "offerings" ? discovery.offer : discovery.audience;
      if (!name || d[kind].some((r) => normalize(r.name) === normalize(name)))
        continue;
      d = putEntity(d, kind, {
        ...newEntity(kind, crypto.randomUUID()),
        ...stamp,
        name,
        description: name,
        sourceIds: [source],
        evidence: discovery.quote,
      });
    }
    if (JSON.stringify(d) === JSON.stringify(discoveryOf(next)))
      throw Error(
        "Los datos ya existen. Editá el Discovery para modificarlos.",
      );
    next = replaceDiscovery(
      next,
      { ...d, updatedBy: ctx.actor, updatedAt: ctx.at },
      ctx,
    );
  } else if (section === "benchmark" && benchmark.length) {
    for (const item of benchmark) {
      const source = evidence(item);
      let brand = externalBrands(next.benchmark).find(
        (b) => normalize(b.name) === normalize(item.brand),
      );
      if (!brand) {
        brand = {
          ...newBrand(item.brand),
          owner: ctx.actor,
          sourceIds: [source],
          rationale: item.practice,
          principal:
            externalBrands(next.benchmark).filter((b) => b.principal).length <
            4,
        };
        next = saveBrand(next, brand);
      }
      const info = {
        sourceIds: [source],
        evidence: item.quote,
        notes: "Propuesta para revisar",
      };
      if (
        !brand.items.some(
          (i) =>
            i.section === "overview" && i.values.description === item.practice,
        )
      )
        next = saveBenchmarkItem(
          next,
          {
            ...newItem("overview", ctx),
            ...info,
            values: { description: item.practice },
          },
          brand.id,
          ctx,
        );
      if (
        !next.benchmark.findings.some(
          (f) =>
            f.values.brand === brand.name &&
            f.values.statement === item.learning,
        )
      )
        next = saveBenchmarkItem(
          next,
          {
            ...newItem("finding", ctx),
            ...info,
            values: {
              brand: brand.name,
              category: "Cómo podemos diferenciarnos",
              statement: item.learning,
              explanation: item.practice,
            },
          },
          undefined,
          ctx,
        );
    }
  } else if (section === "plan" && plan) {
    const source = evidence(plan);
    const findingIds = next.benchmark.findings
      .filter((x) =>
        benchmark.some(
          (b) =>
            x.values.brand === b.brand && x.values.statement === b.learning,
        ),
      )
      .map((f) => f.id);
    const fields: Record<string, Record<string, string>> = {
      positioning: {
        statement: plan.positioning,
        audience: discovery?.audience || "",
        proof: plan.quote,
      },
      objectives: {
        statement: plan.objective,
        indicator: plan.indicator,
        reason: discovery?.opportunity || "",
      },
      channels: {
        channel: plan.channel,
        action: plan.action,
        objective: plan.objective,
      },
      voice: { sound: plan.tone },
    };
    for (const [id, values] of Object.entries(fields)) {
      if (
        next.plan.modules.estrategia?.some(
          (i) =>
            i.section === id &&
            Object.keys(values).every((key) => i.values[key] === values[key]),
        )
      )
        continue;
      next = savePlanItem(
        next,
        {
          ...newItem(id, ctx),
          sourceIds: [source],
          evidence: plan.quote,
          discoveryRefs: [next.discovery.companyProfile.id],
          findingIds,
          values,
        },
        "estrategia",
        [],
        ctx,
      );
    }
  } else throw Error("Falta evidencia para este capítulo.");
  return {
    ...versionChange(next, "incorporation", section, false, true, ctx),
    strategyDraft: { ...draft, applied: { ...draft.applied, [section]: true } },
  };
}
