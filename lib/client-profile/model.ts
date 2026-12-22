import {
  checkedRecords,
  privateCollection,
  validateContracts,
} from "./modules";
import type { ServiceModuleState } from "../../app/v2/os/service-modules";
import type { ModuleRecord } from "../../app/v2/os/modules/types";
import { axisFields, axisValidation, sourceRefs } from "../../app/v2/os/knowledge/axis-sources";
import { campaignSchema } from "../../app/v2/os/knowledge/strategy";
import { z } from "zod";
import { isKnowledge } from "../../app/v2/os/knowledge/state";
import type { KnowledgeState } from "../../app/v2/os/knowledge/types";
import { readReports } from "../../app/v2/os/reports/generator";
import { questionnaireTemplate } from "../../app/v2/os/knowledge/questionnaire";
import { isDeepStrictEqual } from "node:util";

export const profileLimit = 2800000;
export type ProfileDocument = {
  "service-modules"?: ServiceModuleState;
  "service-tasks"?: unknown[];
  [key: `module:${string}`]: ModuleRecord[];
  "knowledge:v1"?: KnowledgeState;
  channels?: unknown[];
  "reports:v1"?: unknown;
  "report-reviews"?: unknown;
};
const changesSchema = z
  .object({
    "service-tasks": z
      .array(
        z
          .object({
            id: z.string().regex(/^SVC-[a-f0-9-]{12}$/),
            clientSlug: z.string(),
            serviceId: z.string(),
            title: z.string().min(1).max(180),
            owner: z.string().max(120),
            status: z.enum(["Por hacer", "En curso", "En aprobación", "Hecho"]),
            due: z.iso.date(),
            prio: z.enum(["Alta", "Media", "Baja"]),
          })
          .passthrough(),
      )
      .max(2000)
      .optional(),
    "knowledge:v1": z.unknown().optional(),
    channels: z
      .array(
        z.object({
          id: z.string(),
          kind: z.enum(["web", "social", "platform"]),
          type: z.string().optional(),
          label: z.string().max(200),
          value: z.string().max(2000),
        }),
      )
      .max(150)
      .optional(),
    "reports:v1": z
      .object({
        version: z.literal(1),
        clientSlug: z.string(),
        reports: z.array(z.unknown()),
      })
      .optional(),
    "report-reviews": z
      .object({
        version: z.literal(1),
        reports: z.record(
          z.string(),
          z
            .object({
              parts: z.record(z.string(), z.unknown()),
              history: z.array(z.unknown()),
            })
            .passthrough(),
        ),
      })
      .optional(),
  })
  .strict();

function checkScope(value: unknown, slug: string) {
  if (!value || typeof value !== "object") return;
  for (const [key, item] of Object.entries(value)) {
    if (
      ["__proto__", "prototype", "constructor"].includes(key) ||
      (key === "clientSlug" && item !== slug)
    )
      throw Error("SCOPE");
    if (key === "demo" && item === true) throw Error("DEMO");
    checkScope(item, slug);
  }
}
const questions = new Set(
  questionnaireTemplate.sections.flatMap((s) => s.questions.map((q) => q.id)),
);
export function changeProfile(
  previous: ProfileDocument,
  changes: unknown,
  slug: string,
  actor: string,
) {
  checkScope(changes, slug);
  const base = z.record(z.string(), z.unknown()).parse(changes);
  const patch: Record<string, unknown> = changesSchema.parse(
    Object.fromEntries(
      Object.entries(base).filter(
        ([key]) => key !== "service-modules" && !privateCollection.test(key),
      ),
    ),
  );
  if (Object.hasOwn(base, "service-modules"))
    patch["service-modules"] = validateContracts(
      previous["service-modules"],
      base["service-modules"],
      actor,
    );
  for (const [key, value] of Object.entries(base))
    if (privateCollection.test(key))
      patch[key] = checkedRecords(
        key,
        value,
        previous[key as `module:${string}`] ?? [],
        previous["service-modules"],
        slug,
        actor,
      );
  if (patch["service-tasks"]) {
    const tasks = patch["service-tasks"] as {
      id: string;
      serviceId: keyof ServiceModuleState["modules"];
    }[];
    const prior = (previous["service-tasks"] ?? []) as typeof tasks;
    if (new Set(tasks.map((t) => t.id)).size !== tasks.length)
      throw Error("TASKS");
    for (const task of tasks) {
      const before = prior.find((t) => t.id === task.id);
      if (before && isDeepStrictEqual(before, task)) continue;
      if (
        task.serviceId === "contenidos" ||
        !previous["service-modules"]?.modules[task.serviceId]?.active ||
        (before && task.serviceId !== before.serviceId)
      )
        throw Error("INACTIVE");
    }
    if (
      prior.some(
        (t) =>
          !previous["service-modules"]?.modules[t.serviceId]?.active &&
          !tasks.some((x) => x.id === t.id),
      )
    )
      throw Error("HISTORY");
  }
  if (!Object.keys(patch).length) throw Error("EMPTY");
  if (
    patch["reports:v1"] &&
    !isDeepStrictEqual(
      readReports(patch["reports:v1"], slug),
      patch["reports:v1"],
    )
  )
    throw Error("REPORT");
  const next = { ...previous, ...patch } as ProfileDocument;
  if ("knowledge:v1" in patch) {
    const value = patch["knowledge:v1"];
    if (
      !isKnowledge(value, slug) ||
      value.revision !== (previous["knowledge:v1"]?.revision ?? 0) + 1 ||
      value.updatedBy !== actor
    )
      throw Error("REVISION");
    if (
      !Array.isArray(value.dependencies) ||
      value.sources.length > 300 ||
      new Set(value.sources.map((s) => s.id)).size !== value.sources.length
    )
      throw Error("SOURCES");
    const oldAxes=previous["knowledge:v1"]?.plan.modules.contenidos??[];
    const items=value.plan.modules.contenidos??[];
    if(new Set(items.map(x=>x.id)).size!==items.length)throw Error("AXIS_DUPLICATE");
    for(const item of items){
      const prior=oldAxes.find(x=>x.id===item.id);
      if(isDeepStrictEqual(item,prior)||(!item.axisRefs&&!prior?.axisRefs))continue;
      if(item.section!=="contentAxes"||item.demo||item.updatedBy!==actor||
        (prior&&!isDeepStrictEqual(prior.axisRefs?.map(r=>r.id),item.axisRefs?.map(r=>r.id)))||
        (!prior&&item.status!=="Borrador")||
        !["Borrador","Validado"].includes(item.status))throw Error("AXIS");
      sourceRefs.parse(item.axisRefs);
      axisFields.parse(item.values);
      if(axisValidation(value,item).length)throw Error("AXIS_SOURCE");
    }
    if (value.strategyDraft !== undefined) {
      const { strategyDraft: r } = value;
      if (
        r.clientSlug !== slug ||
        !r.edited ||
        !r.applied ||
        !r.labels ||
        typeof r.at !== "string" ||
        Object.values(r.labels).some((v) => typeof v !== "string")
      )
        throw Error("STRATEGY");
      campaignSchema.parse(r.data);
    }
    for (const s of value.sources)
      if (
        !s.id ||
        !s.type ||
        typeof s.title !== "string" ||
        typeof s.rawText !== "string" ||
        !s.metadata ||
        !Number.isInteger(s.version)
      )
        throw Error("SOURCE");
    for (const [id, r] of Object.entries(value.questionnaire.responses)) {
      if (
        !questions.has(id) ||
        r.questionId !== id ||
        !(typeof r.value === "string" || Array.isArray(r.value))
      )
        throw Error("QUESTION");
    }
    for (const p of value.proposals)
      if (p.clientSlug !== slug) throw Error("PROPOSAL");
  }
  if (Buffer.byteLength(JSON.stringify(next)) > profileLimit)
    throw Error("SIZE");
  return next;
}
