import { z } from "zod";
import { isKnowledge } from "../../app/v2/os/knowledge/state";
import type { KnowledgeState } from "../../app/v2/os/knowledge/types";
import { readReports } from "../../app/v2/os/reports/generator";
import { questionnaireTemplate } from "../../app/v2/os/knowledge/questionnaire";
import { isDeepStrictEqual } from "node:util";

export const profileLimit = 2800000;
export type ProfileDocument = {
  "knowledge:v1"?: KnowledgeState;
  channels?: unknown[];
  "reports:v1"?: unknown;
  "report-reviews"?: unknown;
};
const changesSchema = z
  .object({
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
  const patch = changesSchema.parse(changes);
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
