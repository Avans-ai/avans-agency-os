"use client";
import {agencyRole} from "../shared-cache";

import {axisExample,sharedOpen} from "../shared-cache";
import {approvedMonth,allowed,checkDates} from "./production";
import type { EditorialPlan } from "./editorial-plan";
import { canEditService } from "../director-data";
import { readLocalJson } from "../local-persistence";
import type { OsClient, OsTask } from "../os-data";
import { useOsStore } from "../os-store";
import { previewActor } from "../preview-roles";
import { projectPortalContent } from "../portal/portal-model";
import { assignmentNotification, contentOwner, contentStageTasks, isUnassigned, workflowNotification, type LocalWrite, type StageTaskResult, type WorkflowNotification } from "../workflow-tasks";
import { resetContentDemo } from "./content-demo-tasks";
import { upsertContentDesignRequest } from "./content-design";
import { validContentDate, addContentComment, applyContentAction, sketchSummary, clientRequests, clientRequestValues, contentComments, contentState, contentTransitions, isDesignReview, PREPRODUCTION_FIELDS, recordContentChange, type ContentAction, type ContentRole } from "./content-workflow";
import { createDesignVersion } from "./design-model";
import { buildGuidelineOverride, GUIDELINE_OVERRIDE_FIELD, guidelineOverrides, type GuidelineWarning } from "./content-guideline-check";
import { actionNeedsAudit, auditGate, AUDITS_FIELD, AUDIT_FIELDS_PROTECTED, withAuditException, withAuditResolution, withAuditRun, type AuditResolution, type AuditRun } from "./content-audit";
import { channelProblems, pieceChannels, publicationDraft, publicationFields, type PublicationDraft } from "./content-channels";
import { cleanWireframe, withWireframe, type Wireframe } from "./content-wireframe";
import { moduleKey, seedRecords } from "./store";
import type { ModuleRecord } from "./types";

export type ContentOperationOptions = { comment?: string; actor?: string; role?: ContentRole; patch?: Record<string, string>; /** Advertencias de lineamientos que el Content decidió ignorar: quedan en el historial. */ guidelineOverride?: GuidelineWarning[];
  /** Revisión inteligente recién corrida: se guarda en la pieza antes de decidir si el envío procede. */ audit?: AuditRun;
  /** Responsables por etapa de Lineamientos > Operación (se aplican en cada transición). */ owners?: Record<string, string> };
/** Registro de una ejecución de IA en la pieza (además del registro del servidor, si existe). */
export type AiRunEntry = { id: string; at: string; actor: string; action: string; provider: string; model: string; status: "ok" | "error"; applied?: boolean; inputTokens?: number; outputTokens?: number; durationMs?: number; loggedOnServer?: boolean; note?: string };
const AI_RUNS_FIELD = "aiRuns";
export function aiRuns(values: Record<string, string | undefined>): AiRunEntry[] { try { const list: unknown = JSON.parse(values[AI_RUNS_FIELD] || "[]"); return Array.isArray(list) ? list as AiRunEntry[] : []; } catch { return []; } }
const withAiRun = (values: Record<string, string>, entry?: AiRunEntry) => entry ? { ...values, [AI_RUNS_FIELD]: JSON.stringify([...aiRuns(values), entry].slice(-80)) } : values;
export type ContentCommentOptions = { text: string; actor?: string; role?: ContentRole; visibility: "client" | "internal"; attachmentUrl?: string; attachmentName?: string; attachmentId?: string; requestId?: string };
const PREPRODUCTION_STATES = ["Preproducción", "Producción de diseño", "Información del cliente"];
function parseOverride(raw?: string): GuidelineWarning[] {
  if (!raw) return [];
  try { const value: unknown = JSON.parse(raw); return Array.isArray(value) ? value as GuidelineWarning[] : []; } catch { return []; }
}
/** Registra que el Content siguió adelante pese a las advertencias de lineamientos (sin IA). */
function withGuidelineOverride(record: ModuleRecord, warnings: GuidelineWarning[], actor: string, at: string, stage: string): ModuleRecord {
  const previous = guidelineOverrides(record.values.guidelineChecks);
  const entry = buildGuidelineOverride(warnings, actor, at, stage, previous);
  const terms = warnings.map((warning) => `«${warning.term}» (${warning.sourceLabel})`).join(", ");
  return { ...record, values: { ...record.values, guidelineChecks: JSON.stringify([...previous, entry]) }, history: [{ at, user: actor, text: `${stage} con advertencias de lineamientos: ${terms}` }, ...record.history] };
}
function auditRunsIncludes(record: ModuleRecord, id: string) {
  try { const list: unknown = JSON.parse(record.values[AUDITS_FIELD] || "[]"); return Array.isArray(list) && list.some((item) => (item as { id?: string })?.id === id); } catch { return false; }
}
function auditHistoryText(run: AuditRun) {
  return `Control de lineamientos (${run.engines.join(" + ")}) · ${run.counts.critical} críticas · ${run.counts.warning} advertencias · ${run.counts.info} informativas${run.ai.status === "no-configurada" ? " · IA no configurada" : run.ai.status === "error" ? " · IA con error" : ""}`;
}
export function useContentOperations(client: OsClient, editorialPlan?:EditorialPlan) {
  const store = useOsStore();
  const acting=agencyRole(store.role);
  const role: ContentRole | undefined = store.role === "operativo" ? "content" : ["admin", "pm", "content", "designer", "client"].includes(store.role) ? store.role as ContentRole : undefined;
  const read = (serviceId: "contenidos" | "diseno-marca", collection: string) => readLocalJson<ModuleRecord[]>(moduleKey(client.slug, serviceId, collection), seedRecords(client.slug, serviceId, collection));

  function current(record: ModuleRecord, requestedRole?: ContentRole) {
    if (!store.localHydrated) throw new Error("Esperá a que termine de cargar la cuenta.");
    if (record.client !== client.slug || record.module !== "contenidos" || record.collection !== "piezas") throw new Error("El contenido no pertenece a esta cuenta.");
    // Explicit client context is used only by the isolated local portal, never as server identity.
    if (requestedRole !== "client" && !canEditService(store.role, client.slug, "contenidos")) throw new Error("Tu rol no puede modificar contenidos de esta cuenta.");
    if (!role && requestedRole !== "client") throw new Error("Este perfil no participa de la revisión de contenidos.");
    const key = moduleKey(client.slug, "contenidos", "piezas");
    const records = read("contenidos", "piezas");
    const fresh = records.find((item) => item.id === record.id && item.client === client.slug);
    if (!fresh) throw new Error("No se encontró el contenido. Volvé a abrirlo.");
    if (fresh.updatedAt !== record.updatedAt || JSON.stringify(fresh.values) !== JSON.stringify(record.values)) throw new Error("El contenido cambió en otra vista. Revisá la versión actual antes de continuar.");
    const tasks = readLocalJson<{ tasks: OsTask[] }>("workspace", { tasks: store.tasks }).tasks;
    return { key, records, fresh, tasks };
  }
  /** Reemplaza la tarea vigente de la etapa (p. ej. respuesta del cliente) dentro del resultado de la cadena. */
  function withCurrent(stage: StageTaskResult, patch: (task: OsTask) => OsTask): StageTaskResult {
    const current = patch(stage.current);
    return { ...stage, current, changed: stage.changed.map((item) => item.id === current.id ? current : item) };
  }
  /** Guarda contenido, cadena de tareas, pedido de diseño, versión y avisos en un solo lote (todo o nada). */
  function save(record: ModuleRecord, records: ModuleRecord[], stage: StageTaskResult, eventId?: string, kind?: Parameters<typeof workflowNotification>[3], extraWrites: LocalWrite[] = []) {
    const task = stage.current;
    const writes: LocalWrite[] = [...extraWrites, { key: moduleKey(client.slug, "contenidos", "piezas"), value: records.map((item) => item.id === record.id && item.client === client.slug ? record : item) }];
    const state = contentState(record);
    // El espacio compartido conserva brief y versiones en la pieza. El módulo
    // de Diseño local usa otro documento y no participa en esa transacción.
    if (!sharedOpen()) {
      const designKey = moduleKey(client.slug, "diseno-marca", "trabajos");
      const designRecords = read("diseno-marca", "trabajos");
      if (state === "Producción de diseño" || (state === "Ajustes" && ["Revisión interna del diseño", "Aprobación final del cliente"].includes(record.values.returnState))) {
        // Un único pedido por contenido, con propuesta, preproducción, pedidos al cliente y recursos del Design System.
        const axis = read("contenidos", "ejes").find((item) => item.id === record.values.eje);
        const result = upsertContentDesignRequest(designRecords, record, { actor: record.user, at: record.updatedAt, taskId: task.id, designer: contentOwner(client, record), system: read("diseno-marca", "sistema"), axis });
        writes.push({ key: designKey, value: result.records });
      } else if (designRecords.some((item) => item.values.contenidoId === record.id)) {
        writes.push({ key: designKey, value: designRecords.map((item) => item.values.contenidoId === record.id && item.client === client.slug ? { ...item, updatedAt: record.updatedAt, values: { ...item.values, estado: ["Aprobado", "Programado", "Publicada"].includes(state) ? "Aprobado" : "En aprobación", tareaId: task.id, archivo: record.values.archivoDiseno || item.values.archivo || "" } } : item) });
      }
      const lastAction = contentTransitions(record).at(-1)?.action;
      if (record.values.archivoDiseno && ["Revisión interna del diseño", "Aprobación final del cliente", "Aprobado", "Programado"].includes(state)) {
        const libraryKey = moduleKey(client.slug, "diseno-marca", "biblioteca");
        const library = read("diseno-marca", "biblioteca");
        const versions = library.filter((item) => item.client === client.slug && item.values.contenidoId === record.id);
        // Una versión ya registrada se reconoce por su archivo o por la versión del contenido: nunca se duplica.
        const same = versions.find((item) => item.values.archivo === record.values.archivoDiseno || item.values.enlace === record.values.archivoDiseno || (Boolean(record.values.version) && item.values.versionContenido === record.values.version));
        const status = ["Aprobado", "Programado"].includes(state) ? "Aprobado" : "En revisión";
        if (same) writes.push({ key: libraryKey, value: library.map((item) => item.id === same.id ? { ...item, updatedAt: record.updatedAt, values: { ...item.values, estado: status } } : item) });
        else if (lastAction === "deliver-design" || lastAction === "resubmit") {
          const previous = versions.sort((a, b) => Number(b.values.version) - Number(a.values.version))[0];
          const result = createDesignVersion(library, { client: client.slug, id: `PIE-${crypto.randomUUID()}`, previousId: previous?.id,
            values: { nombre: record.values.titulo, contenidoId: record.id, pedidoId: designRecords.find((item) => item.values.contenidoId === record.id)?.id || `DIS-${record.id}`, servicioOrigen: "contenidos", categoria: "Redes", archivo: record.values.archivoDiseno, versionContenido: record.values.version || "", responsable: record.values.disenador || record.user, fecha: record.updatedAt.slice(0, 10), estado: status } }, { actor: record.user, at: record.updatedAt });
          // La versión derivada hereda el origen del contenido (demo o manual), como el pedido de diseño.
          writes.push({ key: libraryKey, value: result.records.map((item) => item.id === result.record.id ? { ...item, source: record.source } : item) });
        }
      }
    }
    // Aviso del evento al responsable de la etapa; si la etapa es nueva y no hubo evento, aviso de asignación (id estable).
    const notification: WorkflowNotification | undefined = record.values.calendario || isUnassigned(task.owner) ? undefined : eventId ? workflowNotification(task, eventId, record.updatedAt, kind) : stage.created ? assignmentNotification(task, record.updatedAt) : undefined;
    return store.commitWorkflow(stage.changed, notification, writes);
  }
  function transition(record: ModuleRecord, action: ContentAction, options: ContentOperationOptions = {}) {
    try {
      const { records, fresh, tasks } = current(record, options.role);
      const effectiveRole = options.role === "client" ? "client" : record.values.calendario ? acting as ContentRole : role!;
      const actor = options.actor || previewActor(store.role);
      let base = fresh;
      if (options.audit) {
        if (options.audit.contentHash && options.audit.id && !auditRunsIncludes(fresh, options.audit.id)) base = { ...fresh, values: withAuditRun(fresh.values, options.audit), history: [{ at: options.audit.at, user: actor, text: auditHistoryText(options.audit) }, ...fresh.history] };
      }
      // Antes de enviar a una etapa de aprobación, la revisión inteligente del contenido vigente debe permitirlo.
      if (actionNeedsAudit(action, isDesignReview(fresh))) {
        const gate = auditGate(base.values);
        if (gate.status !== "ok") {
          if (base !== fresh) { const stage = contentStageTasks(client, base, tasks, actor, base.updatedAt); save(base, records, stage); }
          throw new Error(gate.status === "blocked" ? `${gate.message} Corregí el contenido o registrá una excepción autorizada.` : `${gate.message} Volvé a intentar el envío.`);
        }
      }
      let next = applyContentAction(base, action, { ...options, actor, role: effectiveRole });
      if (!record.values.calendario && options.owners && Object.keys(options.owners).length) next = { ...next, values: { ...next.values, ...options.owners } };
      // La etapa nueva completa la tarea vigente y crea (o reabre) la suya: la transición queda vinculada a esa tarea.
      const stage = contentStageTasks(client, next, tasks, actor, next.updatedAt);
      const transitions = contentTransitions(next);
      transitions[transitions.length - 1].responsible = stage.current.owner || contentOwner(client, next);
      transitions[transitions.length - 1].taskId = stage.current.id;
      // El historial y el evento deben apuntar al mismo ciclo de la tarea.
      const last=transitions[transitions.length-1];
      next = record.values.calendario
        ? applyContentAction(base,action,{...options,actor,role:effectiveRole,at:next.updatedAt,responsible:last.responsible,taskId:last.taskId})
        : { ...next, values: { ...next.values, contentTransitions: JSON.stringify(transitions), tareaId: stage.current.id } };
      if (options.guidelineOverride?.length) next = withGuidelineOverride(next, options.guidelineOverride, actor, next.updatedAt, `Enviar a revisión · ${transitions[transitions.length - 1].to}`);
      return save(next, records, stage, `${client.slug}-${record.id}-${transitions[transitions.length - 1].id}`, effectiveRole === "client" ? "client-response" : action === "request-changes" ? "changes" : action.startsWith("approve") ? "approval" : action === "request-information" ? "blocked" : "review");
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo completar la transición.", "error"); return false; }
  }
  function sync(record: ModuleRecord) {
    try {
      const { records, fresh, tasks } = current(record);
      const stage = contentStageTasks(client, fresh, tasks, previewActor(store.role), fresh.updatedAt);
      const previous = tasks.find((item) => item.id === stage.current.id);
      const changedOwner = previous?.owner !== stage.current.owner;
      return save(fresh, records, stage, !previous || changedOwner ? `${client.slug}-${record.id}-${fresh.updatedAt}` : undefined, previous ? "owner" : "assignment");
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo vincular la tarea.", "error"); return false; }
  }
  function comment(record: ModuleRecord, options: ContentCommentOptions) {
    try {
      const { records, fresh, tasks } = current(record, options.role);
      const fromClient = options.role === "client";
      if (fromClient && options.visibility !== "client") throw new Error("Los comentarios del cliente son compartidos.");
      if (fromClient && !projectPortalContent(fresh, client.slug)) throw new Error("Este contenido todavía no está disponible para el cliente.");
      const actor = options.actor || previewActor(store.role);
      let next = addContentComment(fresh, { ...options, actor });
      if (options.requestId) {
        // Respuesta a un pedido estructurado: queda recibido con su material y fecha.
        const list = clientRequests(fresh.values);
        if (!list.some((item) => item.id === options.requestId)) throw new Error("El pedido ya no existe en este contenido.");
        const updated = list.map((item) => item.id === options.requestId ? { ...item, status: "Recibido" as const, responseAt: next.updatedAt, responseBy: actor, response: options.text, attachmentId: options.attachmentId || item.attachmentId, attachmentName: options.attachmentName || item.attachmentName, attachmentUrl: options.attachmentUrl || item.attachmentUrl } : item);
        next = { ...next, values: { ...next.values, ...clientRequestValues(updated) } };
      }
      const last = contentComments(next).at(-1)!;
      const stage = withCurrent(contentStageTasks(client, next, tasks, actor, next.updatedAt), (task) => ({
        ...task,
        ...(fromClient ? { owner: next.values.responsable || client.team.find((p) => /Contenido/.test(p.role))?.name || "Pendiente de asignación", title: `Revisar respuesta del cliente · ${next.values.titulo}`, status: "Por hacer" as const, completedAt: undefined, approver: undefined, approvalTitle: undefined } : {}),
        comments: [...task.comments, { who: actor, when: next.updatedAt, text: options.text || "Adjuntó material" }],
      }));
      return save(next, records, stage, `${client.slug}-${record.id}-${last.id}`, fromClient ? "client-response" : "review");
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo guardar el comentario.", "error"); return false; }
  }
  function saveDraft(values: Record<string, string>, previous?: ModuleRecord, extraWrites: LocalWrite[] | ((record: ModuleRecord) => LocalWrite[]) = []): ModuleRecord | null {
    try {
      if (!store.localHydrated || !["admin", "pm", "content", "operativo"].includes((previous?.values.calendario||!previous)?acting:store.role) || !canEditService(store.role, client.slug, "contenidos")) throw new Error("Tu rol no puede editar propuestas de esta cuenta.");
      if (!values.titulo?.trim()) throw new Error("Completá el título del contenido.");
      if (previous && !["Borrador", "Ajustes"].includes(contentState(previous))) throw new Error("La propuesta está en revisión. Solicitá ajustes antes de modificarla.");
      // En ajustes de diseño se corrige la pieza: la propuesta validada por el cliente no se reescribe.
      if (previous && isDesignReview(previous)) throw new Error("La propuesta ya fue validada: en esta etapa se ajusta el diseño.");
      if(sharedOpen()&&!axisExample(client.slug)&&!previous){
        if(!allowed(acting,"content"))throw Error("El CM crea las piezas del mes.");
        const month=approvedMonth(read("contenidos","calendarios"),values.fecha);
        if(!month)throw Error("Elegí una fecha de un calendario aprobado por el cliente.");
        values={...values,calendario:month.id};
      }
      const data = previous ? current(previous) : {
        records: read("contenidos", "piezas"),
        tasks: readLocalJson<{ tasks: OsTask[] }>("workspace", { tasks: store.tasks }).tasks,
      };
      const at = new Date().toISOString(), actor = previewActor(store.role);
      const override = parseOverride(values[GUIDELINE_OVERRIDE_FIELD]);
      const protectedKeys = new Set(["estado", "clientSnapshot", "contentTransitions", "contentComments", "contentChanges", "preliminaryApprovedAt", "finalApprovedAt", "preliminaryApprovedVersion", "finalApprovedVersion", "materialesVinculados", "returnState", "informationReturnState", "tareaId", "demo", "guidelineChecks", GUIDELINE_OVERRIDE_FIELD, ...AUDIT_FIELDS_PROTECTED, "aiRuns"]);
      const patch = Object.fromEntries(Object.entries(values).filter(([key]) => !protectedKeys.has(key)));
      for (const [field, collection] of [["eje", "ejes"], ["plan", "planes"]]) {
        if (field==="eje" && editorialPlan?.axes.some(axis=>axis.id===patch.eje)) continue;
        if (patch[field] && !read("contenidos", collection).some((item) => item.id === patch[field] && item.client === client.slug)) throw new Error(`La referencia de ${field} no pertenece a este cliente.`);
      }
      // El formulario de metadatos también permite cambiar los destinos de la pieza.
      if (previous && patch.canales && previous.values.copysPorCanal) {
        const draft = publicationDraft({ ...previous.values, ...patch });
        const fields = publicationFields(draft);
        patch.copy = fields.copy;
        patch.copysPorCanal = fields.copysPorCanal;
      }
      const merged = { ...previous?.values, ...patch, estado: previous ? contentState(previous) : "Borrador" };
      let record: ModuleRecord = { ...previous,
        id: previous?.id || `PZA-${crypto.randomUUID()}`, client: client.slug, module: "contenidos", collection: "piezas", source: previous?.source || "manual", createdAt: previous?.createdAt || at, updatedAt: at, user: actor,
        values: previous ? recordContentChange(previous, merged, actor, at) : merged,
        history: [{ at, user: actor, text: previous ? "Actualizó la propuesta de contenido" : "Creó el borrador de contenido" }, ...(previous?.history || [])],
      };
      if (override.length) record = withGuidelineOverride(record, override, actor, at, "Guardar borrador");
      const stage = contentStageTasks(client, record, data.tasks, actor, at);
      record.values.tareaId = stage.current.id;
      const oldTask = data.tasks.find((item) => item.id === stage.current.id);
      const event = !oldTask || oldTask.owner !== stage.current.owner ? `${client.slug}-${record.id}-${at}` : undefined;
      return save(record, previous ? data.records : [record, ...data.records], stage, event, oldTask ? "owner" : "assignment", typeof extraWrites === "function" ? extraWrites(record) : extraWrites) ? record : null;
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo guardar el contenido.", "error"); return null; }
  }
  /** Preproducción: copy definitivo, guion, wireframe, referencias, material e indicaciones antes del diseño. */
  function savePreproduction(record: ModuleRecord, values: Record<string, string>) {
    try {
      if (!["admin", "pm", "content", "operativo"].includes(record.values.calendario?acting:store.role)) throw new Error("La preproducción la completa Contenidos.");
      const { records, fresh, tasks } = current(record);
      if (!PREPRODUCTION_STATES.includes(contentState(fresh))) throw new Error("La preproducción se completa después de la aprobación inicial y antes de la entrega del diseño.");
      const at = new Date().toISOString(), actor = previewActor(store.role);
      const allowed = new Set(PREPRODUCTION_FIELDS.map((field) => field.key));
      const patch = Object.fromEntries(Object.entries(values).filter(([key]) => allowed.has(key)).map(([key, value]) => [key, value.trim()]));
      const next: ModuleRecord = { ...fresh, user: actor, updatedAt: at, values: recordContentChange(fresh, { ...fresh.values, ...patch }, actor, at), history: [{ at, user: actor, text: "Actualizó la preproducción" }, ...fresh.history] };
      return save(next, records, contentStageTasks(client, next, tasks, actor, at));
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo guardar la preproducción.", "error"); return false; }
  }
  function editableProposal(record: ModuleRecord) {
    if (!["admin", "pm", "content", "operativo"].includes(record.values.calendario?acting:store.role)) throw new Error("Tu rol no edita el contenido.");
    const state = contentState(record);
    if (!(state === "Borrador" || (state === "Ajustes" && !isDesignReview(record)))) throw new Error("El copy se edita en Redacción o en Ajustes. En otra etapa, pedí ajustes primero.");
  }
  /** Guardado atómico del editor. La fecha prevista no equivale a programar una publicación. */
  function savePublication(record: ModuleRecord, draft: PublicationDraft, ai?: AiRunEntry) {
    try {
      editableProposal(record);
      const { records, fresh, tasks } = current(record);
      const previous = pieceChannels(fresh.values);
      const problem = channelProblems(draft.channels, draft.formats).find((item) =>
        item.kind !== "unknown" || !item.channel || !previous.includes(item.channel) || !draft.formats[item.channel]);
      if (problem) throw new Error(problem.message);
      if ((draft.date && !validContentDate(draft.date)) || (draft.time && (!draft.date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)))) {
        throw new Error("Completá una fecha válida antes de asignar el horario.");
      }
      if (draft.channels.some((name) => draft.copies[name]?.length > 5000)) throw new Error("Cada copy admite hasta 5000 caracteres en Avans.");
      if(fresh.values.calendario){
        if(!allowed(acting,"content")||!validContentDate(draft.date)||"MES-"+draft.date.slice(0,7)!==fresh.values.calendario)throw Error("Elegí una fecha del mes aprobado.");
        if(fresh.values.inicioMaximo)checkDates(fresh.values.inicioMaximo,fresh.values.finalMaximo,draft.date);
      }
      const fields = publicationFields(draft);
      const at = new Date().toISOString(), actor = previewActor(store.role);
      const changed = fields.copy !== (fresh.values.copy || "") || fields.copysPorCanal !== (fresh.values.copysPorCanal || "");
      const source = ai ? `IA · ${ai.provider} · ${ai.model} · revisado por ${actor}` : `Manual · ${actor}`;
      let values = recordContentChange(fresh, { ...fresh.values, ...fields, ...(changed ? { copyOrigen: source } : {}) }, actor, at);
      values = withAiRun(values, ai ? { ...ai, applied: true } : undefined);
      const text = ai ? `Aplicó una propuesta de IA al copy (${ai.action}) y la revisó` : changed ? "Editó el copy de la publicación" : "Actualizó la planificación de la publicación";
      const next: ModuleRecord = { ...fresh, user: actor, updatedAt: at, values, history: [{ at, user: actor, text }, ...fresh.history] };
      if (!save(next, records, contentStageTasks(client, next, tasks, actor, at))) return null;
      store.notify("Cambios guardados en Avans", "success");
      return next;
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo guardar la publicación.", "error"); return null; }
  }
  /** Guarda el boceto (base, de IA o editado). Se edita en Redacción, Ajustes y Coordinación de producción. */
  function saveWireframe(record: ModuleRecord, wireframe: Wireframe, ai?: AiRunEntry) {
    try {
      if (!["admin", "pm", "content", "operativo"].includes(record.values.calendario?acting:store.role)) throw new Error("Tu rol no edita el boceto.");
      const { records, fresh, tasks } = current(record);
      const state = contentState(fresh);
      if (!(["Borrador", "Preproducción"].includes(state) || (state === "Ajustes" && !isDesignReview(fresh)))) throw new Error("El boceto se edita en Redacción, Ajustes o Coordinación de producción.");
      const at = new Date().toISOString(), actor = previewActor(store.role);
      const clean = cleanWireframe(wireframe);
      let values: Record<string, string> = withWireframe(fresh.values, clean);
      if(state==="Preproducción"&&(!fresh.values.preWireframe||fresh.values.preWireframe===sketchSummary(fresh.values)))values.preWireframe=sketchSummary(values);
      values = withAiRun(recordContentChange(fresh, values, actor, at), ai ? { ...ai, applied: true } : undefined);
      const next: ModuleRecord = { ...fresh, user: actor, updatedAt: at, values, history: [{ at, user: actor, text: clean.source === "ia" ? "Guardó un boceto propuesto por IA" : clean.source === "base" ? "Generó la estructura base del boceto" : "Editó el boceto" }, ...fresh.history] };
      if (!save(next, records, contentStageTasks(client, next, tasks, actor, at))) return null;
      store.notify("Boceto guardado", "success");
      return next;
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo guardar el boceto.", "error"); return null; }
  }
  /** Registra en la pieza una corrida de IA cuya propuesta no se aplicó (o que falló). */
  function logAiRun(record: ModuleRecord, entry: AiRunEntry) {
    try {
      const { records, fresh, tasks } = current(record);
      const next: ModuleRecord = { ...fresh, updatedAt: entry.at, values: withAiRun(fresh.values, entry), history: [{ at: entry.at, user: entry.actor, text: `IA · ${entry.action} · ${entry.status === "ok" ? "propuesta generada" : "error del proveedor"}` }, ...fresh.history] };
      return save(next, records, contentStageTasks(client, next, tasks, entry.actor, entry.at)) ? next : null;
    } catch { return null; }
  }
  /** Guarda una revisión inteligente en el historial de la pieza (se puede volver a correr cuando se quiera). */
  function recordAudit(record: ModuleRecord, run: AuditRun) {
    try {
      const { records, fresh, tasks } = current(record);
      if (auditRunsIncludes(fresh, run.id)) return fresh;
      const next: ModuleRecord = { ...fresh, updatedAt: run.at, values: withAuditRun(fresh.values, run), history: [{ at: run.at, user: run.actor, text: auditHistoryText(run) }, ...fresh.history] };
      return save(next, records, contentStageTasks(client, next, tasks, run.actor, run.at)) ? next : null;
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo guardar la revisión.", "error"); return null; }
  }
  /** Excepción autorizada (PM o admin) sobre los incumplimientos críticos de la última revisión. */
  function registerException(record: ModuleRecord, auditId: string, justification: string) {
    try {
      const { records, fresh, tasks } = current(record);
      const at = new Date().toISOString(), actor = previewActor(store.role);
      const result = withAuditException(fresh.values, { auditId, actor, role: record.values.calendario?acting:store.role, justification, at });
      const next: ModuleRecord = { ...fresh, user: actor, updatedAt: at, values: result.values, history: [{ at, user: actor, text: `Registró una excepción sobre ${result.exception.findingIds.length} incumplimiento(s) crítico(s): ${result.exception.justification}` }, ...fresh.history] };
      if (!save(next, records, contentStageTasks(client, next, tasks, actor, at))) return null;
      store.notify("Excepción registrada en el historial", "success");
      return next;
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo registrar la excepción.", "error"); return null; }
  }
  /** Cómo se resolvió una observación y si deja un aprendizaje (se revisa en Lineamientos). */
  function recordResolution(record: ModuleRecord, resolution: Omit<AuditResolution, "id" | "at" | "actor">) {
    try {
      const { records, fresh, tasks } = current(record);
      const at = new Date().toISOString(), actor = previewActor(store.role);
      const entry: AuditResolution = { ...resolution, id: `RES-${Date.now().toString(36).toUpperCase()}`, at, actor };
      const next: ModuleRecord = { ...fresh, updatedAt: at, values: withAuditResolution(fresh.values, entry), history: [{ at, user: actor, text: `Clasificó la observación ${resolution.findingId} como ${resolution.learning === "puntual" ? "corrección puntual" : resolution.learning === "recurrente" ? "aprendizaje recurrente (pendiente de revisión)" : "pedido de cambio de lineamientos (pendiente de aprobación)"}` }, ...fresh.history] };
      return save(next, records, contentStageTasks(client, next, tasks, actor, at)) ? next : null;
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo registrar la resolución.", "error"); return null; }
  }
  /** Quita solo los registros de demostración de esta cuenta y los vuelve a cargar. */
  function resetDemo() {
    try {
      if (!store.localHydrated || !["admin", "pm", "content", "operativo"].includes(store.role) || !canEditService(store.role, client.slug, "contenidos")) throw new Error("Tu rol no puede reiniciar los datos de esta cuenta.");
      let summary = { removed: 0, kept: 0 };
      const ok = store.commitTasks((tasks) => { const result = resetContentDemo(client.slug, tasks); summary = result; return result.tasks; }, resetContentDemo(client.slug, store.tasks).writes);
      if (ok) store.notify(`Datos de demostración reiniciados · ${summary.kept} registros manuales conservados`, "success");
      return ok;
    } catch (error) { store.notify(error instanceof Error ? error.message : "No se pudo reiniciar la demostración.", "error"); return false; }
  }
  function saveDeadlines(record:ModuleRecord,start:string,end:string){
    try{
      const {records,fresh,tasks}=current(record);
      if(!allowed(acting,"pm")||!fresh.values.calendario)throw Error("Las fechas las carga el PM.");
      checkDates(start,end,fresh.values.fecha);
      const at=new Date().toISOString(),actor=previewActor(store.role);
      const next={...fresh,user:actor,updatedAt:at,values:{...fresh.values,inicioMaximo:start,finalMaximo:end},history:[{user:actor,at,text:"Definió los plazos de producción · "+start+" / "+end},...fresh.history]};
      return save(next,records,contentStageTasks(client,next,tasks,actor,at));
    }catch(error){store.notify(error instanceof Error?error.message:"Revisá las fechas.","error");return false;}
  }
  return { transition, sync, comment, saveDeadlines, saveDraft, savePreproduction, resetDemo, savePublication, saveWireframe, logAiRun, recordAudit, registerException, recordResolution };
}
