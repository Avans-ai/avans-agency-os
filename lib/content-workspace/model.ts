import {checkMonths,checkProductionEdit,matchProductionStep} from "./production-guard";
import {monthKey,productionIndexKey,indexProduction} from "../../app/v2/os/modules/production";
import { editorialRevision, editorialAxes } from "../../app/v2/os/modules/editorial-plan";
import { isDeepStrictEqual as same } from "node:util";
import { z } from "zod";
import {
  actionNeedsAudit,
  auditGate,
  auditExceptions,
  contentHash,
  runRuleAudit,
  withAuditException,
} from "../../app/v2/os/modules/content-audit";
import {
  applyContentAction,
  contentState,
  contentTransitions,
  isDesignReview,
  type ContentRole,
} from "../../app/v2/os/modules/content-workflow";
import { lines } from "../../app/v2/os/modules/content-guidelines-model";
import type { ModuleRecord } from "../../app/v2/os/modules/types";
import type { EditorialContext } from "../client-profile/editorial";
import type { ContentAiRequest } from "../content-ai/request";

export const documentLimit = 2500000;
export const guideKey = "content-guidelines:v2";
export const piecesKey = "module:contenidos:piezas";
export const scopePattern =
  /^(?:module:contenidos:[a-z0-9-]{1,60}|workflow|content-guidelines:(?:v2|learnings)|service-guidelines:contenidos)$/;
const values = z.record(z.string().max(100), z.string().max(800000));
const entry = z.object({
  id: z.string().min(1).max(100),
  client: z.string(),
  module: z.literal("contenidos"),
  collection: z.string(),
  source: z.enum(["manual", "integration"]),
  user: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  values,
  history: z.array(
    z.object({ at: z.string(), user: z.string(), text: z.string() }),
  ),
});
const guide = z.object({
  revision: z.number().int().min(0),
  values: z.record(z.string().max(64), z.string().max(16000)),
  stages: z.record(
    z.string(),
    z.object({ owner: z.string(), validators: z.string() }),
  ),
});
const envelope = z.object({
  revision: z.number().int().nonnegative(),
  changes: z.record(z.string().regex(scopePattern), z.unknown()),
});
export type SharedDoc = Record<string, unknown>;
export const activeGuide = (doc: SharedDoc) =>
  guide.parse(doc[guideKey] || { revision: 0, values: {}, stages: {} });
export const records = (doc: SharedDoc, key: string): ModuleRecord[] =>
  entry
    .array()
    .max(3000)
    .parse(doc[key] ?? []);
function validTransition(
  prev: ModuleRecord,
  next: ModuleRecord,
  role: ContentRole,
  actor: string,
  doc: SharedDoc,
  profile?: EditorialContext,
) {
  const old = contentTransitions(prev),
    events = contentTransitions(next);
  const exceptions = auditExceptions(prev.values),
    incoming = auditExceptions(next.values);
  if (!same(exceptions, incoming)) {
    const addition = incoming.at(-1);
    if (
      !addition ||
      addition.actor !== actor ||
      addition.role !== role ||
      !same(exceptions, incoming.slice(0, -1))
    )
      throw Error("EXCEPTION");
    const rebuilt = withAuditException(
      { ...next.values, auditExceptions: JSON.stringify(exceptions) },
      {
        actor,
        role,
        auditId: addition.auditId,
        at: addition.at,
        justification: addition.justification,
      },
    );
    if (!same(rebuilt.exception, addition)) throw Error("EXCEPTION");
  }
  // En preproducción todavía se prepara el boceto. El copy queda congelado.
  const pre=contentState(prev)==="Preproducción"&&contentState(next)==="Preproducción"&&role!=="designer";
  const changesCopy = contentHash(pre?{...prev.values,wireframe:next.values.wireframe,wireframesPorCanal:next.values.wireframesPorCanal}:prev.values) !== contentHash(next.values);
  const mayWrite =
    contentState(prev) === "Borrador" ||
    (contentState(prev) === "Ajustes" && !isDesignReview(prev));
  if (
    changesCopy &&
    (!mayWrite ||
      role === "designer" ||
      contentState(prev) !== contentState(next))
  )
    throw Error("FROZEN");
  if (contentState(prev) === contentState(next)) {
    if (!same(old, events)) throw Error("HISTORY");
    return;
  }
  const t = events.at(-1);
  if (
    !t ||
    t.actor !== actor ||
    events.length !== old.length + 1 ||
    !same(events.slice(0, -1), old) ||
    t.from !== contentState(prev) ||
    t.to !== contentState(next)
  )
    throw Error("HISTORY");
  const expected = applyContentAction(prev, t.action, {
    actor,
    role,
    comment: t.comment,
    at: t.at,
    taskId: t.taskId,
    responsible: t.responsible,
    patch: next.values,
  });
  if(prev.values.calendario)matchProductionStep(expected,next,actor);
  if (contentState(expected) !== contentState(next)) throw Error("STATE");
  if (actionNeedsAudit(t.action, isDesignReview(prev))) {
    const g = activeGuide(doc),
      gate = auditGate(next.values);
    if (gate.status !== "ok" || gate.run.guidelinesRevision !== editorialRevision(g.revision,profile?.plan))
      throw Error("AUDIT");
    const v = {...g.values,...profile?.plan.values};
    const checked = runRuleAudit({
      values: next.values,
      guidelines: {
        forbiddenWords: lines(v.forbiddenWords),
        avoidExpressions: lines(v.avoidExpressions),
        writingRules: lines(v.writingRules),
        allowedWords: lines(v.allowedWords),
        fichaAvoid: profile?.glossary?.avoid ?? [],
        fichaUse: profile?.glossary?.use ?? [],
        donts:
          profile?.donts.map((d) => ({ ...d, source: "plan" as const })) ?? [],
      },
      peers: [],
    });
    if (
      checked.findings.some((f) => f.severity === "critical") &&
      !gate.exception
    )
      throw Error("CRITICAL");
  }
}
export function changeDocument(
  previous: SharedDoc,
  body: unknown,
  slug: string,
  role: ContentRole,
  actor: string,
  profile?: EditorialContext,
  acting:ContentRole=role,
) {
  const { revision, changes } = envelope.parse(body);
  const next = { ...previous, ...changes };
  if (!Object.keys(changes).length || role === "client") throw Error("SCOPE");
  if(!["pm","admin"].includes(role)&&[guideKey,"module:contenidos:ejes","service-guidelines:contenidos"].some(key=>key in changes)) throw Error("GUIDE");
  if (monthKey in changes && Object.keys(changes).length!==1)throw Error("CALENDAR");
  if (guideKey in changes) {
    const prior = activeGuide(previous),
      now = activeGuide(next);
    if (
      !["content", "pm", "admin"].includes(role) ||
      now.revision <= prior.revision ||
      (!["pm", "admin"].includes(role) && !same(now.stages, prior.stages))
    )
      throw Error("GUIDE");
  }
  if ("workflow" in changes) {
    const workflow = z
      .object({
        tasks: z
          .array(z.object({ id: z.string().refine(id=>!id.startsWith("SVC-")), clientSlug: z.literal(slug) }))
          .max(3000),
        seq: z.number().int(),
        ideas: z.array(z.unknown()).max(0),
        services: z.record(z.string(), z.array(z.string())),
      })
      .parse(next.workflow);
    if (new Set(workflow.tasks.map((t) => t.id)).size !== workflow.tasks.length)
      throw Error("TASKS");
  }
  const learningKey = "content-guidelines:learnings";
  if (learningKey in changes) {
    const schema = z
      .array(
        z
          .object({
            id: z.string().min(1),
            actor: z.string(),
            at: z.string(),
            kind: z.enum(["recurrente", "lineamiento"]),
            text: z.string().min(1).max(4000),
            status: z.enum(["pendiente", "aprobado", "descartado", "aplicado"]),
            decidedBy: z.string().optional(),
          })
          .passthrough(),
      )
      .max(300);
    const list = schema.parse(next[learningKey]),
      prior = schema.parse(previous[learningKey] ?? []);
    if (
      new Set(list.map((l) => l.id)).size !== list.length ||
      list.length < prior.length
    )
      throw Error("LEARNINGS");
    const old = new Map(prior.map((item) => [item.id, item]));
    for (const item of list) {
      const was = old.get(item.id);
      if (!was) {
        if (item.actor !== actor || item.status !== "pendiente")
          throw Error("LEARNINGS");
        continue;
      }
      if (
        !same(was, item) &&
        (!["admin", "pm"].includes(role) ||
          item.decidedBy !== actor ||
          was.text !== item.text ||
          was.kind !== item.kind)
      )
        throw Error("LEARNINGS");
    }
    const remaining = list.filter((l) => old.has(l.id));
    if (
      !same(
        prior.slice(0, remaining.length).map((l) => l.id),
        remaining.map((l) => l.id),
      )
    )
      throw Error("LEARNINGS");
  }
  for (const key of Object.keys(changes)) {
    if (!key.startsWith("module:")) continue;
    const items = records(next, key),
      existing = records(previous, key);
    const map = new Map(items.map((item) => [item.id, item]));
    if (
      map.size !== items.length ||
      items.some(
        (item) => item.client !== slug || item.collection !== key.slice(18),
      )
    )
      throw Error("SCOPE");
    if (key!==piecesKey && (key===monthKey||key==="module:contenidos:ideas"?acting:role)==="designer") throw Error("FORBIDDEN");
    if (key===monthKey)checkMonths(existing,items,slug,acting,actor);
    if (key === "module:contenidos:ideas") {
      // El proyecto solo se asigna durante la captura, después de comprobar el acceso.
      const previousIdeas = new Map(existing.map(item => [item.id, item.values]));
      for (const item of items) {
        const old = previousIdeas.get(item.id);
        if (item.values.projectId !== old?.projectId || item.values.proyecto !== old?.proyecto)
          throw Error("SCOPE");
      }
    }
    if (key !== piecesKey) continue;
    const months=records(previous,monthKey);
    const old = new Map(existing.map((r) => [r.id, r]));
    for (const x of existing) if (!map.has(x.id)) throw Error("DELETION");
    const activeAxes = new Set(editorialAxes(profile?.plan, slug, records(next, "module:contenidos:ejes"))
      .filter(a => a.values.estado !== "Pausado" && a.values.estado !== "En revisión")
      .map(a => a.id));
    for (const item of items) {
      const earlier = old.get(item.id);
      const writer=item.values.calendario?acting:role;
      checkProductionEdit(earlier,item,months,writer,actor);
      if (
        writer === "designer" &&
        (!earlier ||
          [
            "copy",
            "copysPorCanal",
            "titulo",
            "idea",
            "eje",
            "canales",
            "formatos",
          ].some((k) => earlier.values[k] !== item.values[k]))
      )
        throw Error("FORBIDDEN");
      const submitting = earlier && (contentState(earlier) === "Borrador" || (earlier.values.calendario && contentState(earlier) === "Ajustes")) && contentState(item) === "Revisión interna de producción";
      if (profile?.plan && item.values.eje && (earlier?.values.eje !== item.values.eje || submitting)
        && !activeAxes.has(item.values.eje)) throw Error("AXIS");
      if (earlier) validTransition(earlier, item, writer, actor, next, profile);
      else if (
        contentState(item) !== "Borrador" ||
        contentTransitions(item).length ||
        auditExceptions(item.values).length
      )
        throw Error("NEW_STATE");
    }
  }
  if(monthKey in changes||piecesKey in changes){
    const index=indexProduction(records(next,monthKey),records(next,piecesKey));
    if(index.length)next[productionIndexKey]=index;
  }
  if (Buffer.byteLength(JSON.stringify(next)) > documentLimit)
    throw Error("SIZE");
  return { document: next, revision };
}

// En cuentas compartidas las reglas, ejes y ejemplos se leen de la cuenta autorizada.
export function withVerifiedContext(
  input: ContentAiRequest,
  doc: SharedDoc,
  name: string,
  profile?: EditorialContext,
): ContentAiRequest {
  const saved = activeGuide(doc),
    clientSlug = input.clientSlug;
  if (editorialRevision(saved.revision,profile?.plan) !== input.guidelines.revision) throw Error("STALE");
  const values = Object.fromEntries(
    Object.entries({...saved.values,...profile?.plan.values}).map(([k, v]) => [k, v.slice(0, 4000)]),
  );
  const axes = editorialAxes(profile?.plan,clientSlug,records(doc, "module:contenidos:ejes"))
    .slice(0, 30)
    .map((a) => ({
      clientSlug,
      id: a.id,
      name: (a.values.nombre || "").slice(0, 160),
      description: (a.values.descripcion || a.values.objetivo || "").slice(
        0,
        600,
      ),
    }));
  const peers = records(doc, piecesKey)
    .filter((p) => p.id !== input.piece.id)
    .slice(0, 40)
    .map((p) => ({
      clientSlug,
      id: p.id,
      title: (p.values.titulo || "").slice(0, 200),
      copy: (p.values.copy || "").slice(0, 1200),
    }));
  const learns = z
    .array(z.object({ status: z.string(), kind: z.string(), text: z.string() }))
    .safeParse(doc["content-guidelines:learnings"]);
  const learnings = (learns.data || [])
    .filter((l) => l.status === "aprobado" || l.status === "aplicado")
    .slice(0, 30)
    .map((l) => ({
      clientSlug,
      kind: l.kind.slice(0, 40),
      text: l.text.slice(0, 600),
    }));
  if (profile?.glossary?.tone && !values.tone)
    values.tone = profile.glossary.tone.slice(0, 4000);
  if (profile?.writingRules && !values.writingRules)
    values.writingRules = profile.writingRules;
  const glossary = {
    use: [
      ...new Set([
        ...lines(values.allowedWords),
        ...(profile?.glossary?.use ?? []),
      ]),
    ]
      .slice(0, 80)
      .map((x) => x.slice(0, 80)),
    avoid: [
      ...new Set([
        ...lines(values.forbiddenWords),
        ...(profile?.glossary?.avoid ?? []),
      ]),
    ]
      .slice(0, 80)
      .map((x) => x.slice(0, 80)),
  };
  return {
    ...input,
    clientName: name.slice(0, 120),
    guidelines: { clientSlug, revision: input.guidelines.revision, values },
    axes,
    peers,
    learnings,
    glossary,
    documents: profile?.documents ?? [],
    donts: profile?.donts ?? [],
  };
}
