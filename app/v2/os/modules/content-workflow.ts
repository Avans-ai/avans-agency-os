import {dayAfter,productionActions,checkDates,productionRole,teamRoles} from "./production";
import {todayIso} from "../metrics/period";
import {channelCopy,formatShape} from "./content-channels";
import { layoutNames, type Layout } from "./sketch-layout";
import {wireframeFor} from "./content-wireframe";
import type { ModuleRecord } from "./types";
import { channelProblems, formatDimensions, isContentChannel, pieceChannels, pieceFormats } from "./content-channels";

export const CONTENT_STATES = ["Borrador", "Revisión interna de producción", "Revisión preliminar del cliente", "Información del cliente", "Ajustes", "Preproducción", "Producción de diseño", "Revisión interna del diseño", "Aprobación final del cliente", "Aprobado", "Programado", "Publicada"] as const;
export type ContentState = typeof CONTENT_STATES[number];
export type ContentRole = "admin" | "pm" | "content" | "designer" | "client";
export type ContentAction = "submit" | "approve-internal" | "approve-preliminary" | "request-changes" | "resubmit" | "request-information" | "provide-information" | "send-to-design" | "deliver-design" | "approve-design" | "approve-final" | "schedule";
/** Instancia de revisión a la que pertenece un comentario. */
export type ReviewKind = "internal-review" | "client-review" | "adjustment" | "final-approval" | "comment";
export const REVIEW_KIND_LABEL: Record<ReviewKind, string> = { "internal-review": "Revisión interna", "client-review": "Revisión del cliente", adjustment: "Ajustes", "final-approval": "Aprobación final", comment: "Comentario" };
export type ContentTransition = { id: string; from: ContentState; to: ContentState; actor: string; at: string; comment: string; responsible: string; taskId: string; action: ContentAction; version?: string };
export type ContentComment = { id: string; actor: string; at: string; text: string; visibility: "client" | "internal"; attachmentUrl?: string; attachmentId?: string; attachmentName?: string; version?: string; stage?: string; kind?: ReviewKind; requestId?: string };
/** Cambio editorial registrado: qué campos cambiaron, en qué versión y a pedido de quién. */
export type ContentChange = { id: string; at: string; actor: string; version: string; fields: string[]; requestedBy?: string; request?: string };
const LEGACY: Record<string, ContentState> = { Idea: "Borrador", Brief: "Borrador", "En producción": "Producción de diseño", "En revisión": "Revisión interna del diseño", "En aprobación": "Aprobación final del cliente", "Cambios pedidos": "Ajustes", Programada: "Programado" };

/** Las ocho etapas visibles del flujo, con su equivalente en el tablero Monday de Avans. */
export const CONTENT_FLOW: { step: number; label: string; monday: string; states: ContentState[] }[] = [
  { step: 1, label: "Borrador", monday: "Borrador", states: ["Borrador"] },
  { step: 2, label: "Revisión interna de producción", monday: "Revisión de borrador interna", states: ["Revisión interna de producción"] },
  { step: 3, label: "Revisión preliminar del cliente", monday: "Revisión de borrador del cliente", states: ["Revisión preliminar del cliente", "Información del cliente"] },
  { step: 4, label: "Ajustes", monday: "Ajustes", states: ["Ajustes"] },
  { step: 5, label: "Producción de diseño", monday: "Aprobado · Producción", states: ["Preproducción", "Producción de diseño"] },
  { step: 6, label: "Revisión interna del diseño", monday: "Revisión de producción interna", states: ["Revisión interna del diseño"] },
  { step: 7, label: "Aprobación final del cliente", monday: "Revisión de producción del cliente", states: ["Aprobación final del cliente", "Aprobado"] },
  { step: 8, label: "Programado", monday: "Programado", states: ["Programado", "Publicada"] },
];
export const MONDAY_STATE: Record<ContentState, string> = {
  Borrador: "Borrador", "Revisión interna de producción": "Revisión de borrador interna", "Revisión preliminar del cliente": "Revisión de borrador del cliente", "Información del cliente": "Información del cliente", Ajustes: "Ajustes", Preproducción: "Aprobado", "Producción de diseño": "Producción", "Revisión interna del diseño": "Revisión de producción interna", "Aprobación final del cliente": "Revisión de producción del cliente", Aprobado: "Aprobado", Programado: "Programado", Publicada: "Programado",
};

/* ───────── Etapas de validación (configurables por cliente en Lineamientos > Operación) ─────────
 * Cada etapa agrupa estados de la máquina y tiene un rol responsable. Quién la ejecuta y quién valida
 * se define por cliente; la pieza guarda esa asignación en `stageOwners` al crearse y en cada paso. */
export type ContentStageId = "redaccion" | "revision-interna" | "cliente" | "produccion" | "diseno" | "revision-diseno" | "aprobacion-final" | "programacion";
export type ContentStageRole = "content" | "pm" | "client" | "designer";
export const STAGE_ROLE_LABEL: Record<ContentStageRole, string> = { content: "Content Manager", pm: "Project Manager", client: "Cliente", designer: "Diseñador" };
export const CONTENT_STAGES: { id: ContentStageId; label: string; role: ContentStageRole; does: string; states: ContentState[] }[] = [
  { id: "redaccion", label: "Redacción", role: "content", does: "Verificá el copy y el boceto de cada canal. Editá lo necesario antes de enviarlos al gestor.", states: ["Borrador"] },
  { id: "revision-interna", label: "Revisión interna", role: "pm", does: "Aprueba internamente o pide ajustes.", states: ["Revisión interna de producción"] },
  { id: "cliente", label: "Aprobación del cliente", role: "client", does: "Aprueba la propuesta, pide cambios o comenta.", states: ["Revisión preliminar del cliente", "Información del cliente"] },
  { id: "produccion", label: "Coordinación de producción", role: "content", does: "Prepara con Diseño la producción final y envía el pedido.", states: ["Preproducción"] },
  { id: "diseno", label: "Diseño", role: "designer", does: "Toma el trabajo, sube la pieza y la marca lista para revisión.", states: ["Producción de diseño"] },
  { id: "revision-diseno", label: "Revisión de la pieza", role: "content", does: "Revisa la pieza diseñada y la envía al cliente o pide ajustes.", states: ["Revisión interna del diseño"] },
  { id: "aprobacion-final", label: "Aprobación final del cliente", role: "client", does: "Aprueba la pieza final o pide cambios.", states: ["Aprobación final del cliente"] },
  { id: "programacion", label: "Programación", role: "content", does: "Registra fecha y hora de publicación.", states: ["Aprobado", "Programado", "Publicada"] },
];
const DESIGN_RETURNS = ["Producción de diseño", "Revisión interna del diseño", "Aprobación final del cliente"];
/** Etapa vigente de un estado. Los ajustes vuelven a Redacción o a Diseño según lo que se observó. */
export function stageIdForState(state: ContentState, returnState?: string): ContentStageId {
  if (state === "Ajustes") return DESIGN_RETURNS.includes(returnState || "") ? "diseno" : "redaccion";
  return CONTENT_STAGES.find((stage) => stage.states.includes(state))?.id ?? "redaccion";
}
export function stageIndex(id: ContentStageId) {
  return CONTENT_STAGES.findIndex((stage) => stage.id === id);
}
export type StageOwners = Partial<Record<ContentStageId, string>>;
/** Responsables por etapa guardados en la pieza (tomados de Lineamientos > Operación). */
export function stageOwnersOf(values: Record<string, string | undefined>): StageOwners {
  try {
    const parsed: unknown = JSON.parse(values.stageOwners || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter(([key, value]) => CONTENT_STAGES.some((stage) => stage.id === key) && typeof value === "string" && value.trim())) as StageOwners;
  } catch { return {}; }
}

/** Read compatibility only: old records and their history are never rewritten on mount. */
export function contentState(record: ModuleRecord): ContentState {
  const state = record.values.estado;
  return CONTENT_STATES.includes(state as ContentState) ? state as ContentState : LEGACY[state] ?? "Borrador";
}
export function contentFlowStep(state: ContentState) {
  return CONTENT_FLOW.find((step) => step.states.includes(state))?.step ?? 1;
}
export function contentTransitions(record: ModuleRecord): ContentTransition[] {
  return readArray<ContentTransition>(record.values.contentTransitions);
}
export function contentComments(record: ModuleRecord): ContentComment[] {
  return readArray<ContentComment>(record.values.contentComments);
}
export function contentChanges(record: ModuleRecord): ContentChange[] {
  return readArray<ContentChange>(record.values.contentChanges);
}
export function readArray<T>(raw?: string): T[] {
  try { const value: unknown = JSON.parse(raw || "[]"); return Array.isArray(value) ? value : []; } catch { return []; }
}
export function safeContentUrl(value?: string) {
  if (!value) return false;
  try { return ["https:", "http:"].includes(new URL(value).protocol); } catch { return false; }
}
const DESIGN_STATES: ContentState[] = ["Revisión interna del diseño", "Aprobación final del cliente", "Aprobado", "Programado", "Publicada"];
/** Etapas en las que el material de trabajo es la pieza diseñada (y no la propuesta). */
export function isDesignReview(record: ModuleRecord, state = contentState(record)) {
  return DESIGN_STATES.includes(state) || (state === "Ajustes" && ["Revisión interna del diseño", "Aprobación final del cliente"].includes(record.values.returnState));
}
/** Cada reenvío de la propuesta a revisión interna después de ajustes genera una nueva versión. */
export function proposalVersion(record: ModuleRecord) {
  return Math.max(1, contentTransitions(record).filter((entry) => entry.action === "submit" || (entry.action === "resubmit" && entry.to === "Revisión interna de producción")).length);
}
export function contentVersionLabel(record: ModuleRecord, state = contentState(record)) {
  return isDesignReview(record, state) ? `Diseño ${record.values.version || "v1"}` : `Propuesta v${proposalVersion(record)}`;
}
export function reviewKind(state: ContentState, action?: ContentAction): ReviewKind {
  if (action === "approve-final") return "final-approval";
  if (action === "approve-preliminary") return "client-review";
  if (state === "Revisión interna de producción" || state === "Revisión interna del diseño") return "internal-review";
  if (state === "Revisión preliminar del cliente" || state === "Información del cliente") return "client-review";
  if (state === "Aprobación final del cliente") return "final-approval";
  if (state === "Ajustes") return "adjustment";
  return "comment";
}

/* «Qué necesitamos del cliente» como pedidos estructurados. */
export const CLIENT_REQUEST_TYPES = ["Fotografías", "Videos", "Información", "Testimonios", "Datos", "Aprobaciones", "Accesos", "Otros"] as const;
export type ClientRequestType = typeof CLIENT_REQUEST_TYPES[number];
export type ClientRequest = { id: string; type: ClientRequestType; detail: string; status: "Pendiente" | "Recibido"; responseAt?: string; responseBy?: string; response?: string; attachmentId?: string; attachmentName?: string; attachmentUrl?: string };
export function clientRequests(values: Record<string, string>): ClientRequest[] {
  const parsed = readArray<ClientRequest>(values.clientRequests).filter((item) => item && typeof item.detail === "string" && CLIENT_REQUEST_TYPES.includes(item.type));
  if (parsed.length || !values.necesitaCliente?.trim()) return parsed;
  // Registros anteriores: el texto libre se interpreta como un único pedido de información (solo lectura).
  return [{ id: "REQ-LEGACY", type: "Información", detail: values.necesitaCliente.trim(), status: "Pendiente" }];
}
/** Guarda los pedidos y mantiene el texto `necesitaCliente` para la compatibilidad con vistas anteriores. */
export function clientRequestValues(requests: ClientRequest[]) {
  const clean = requests.filter((item) => item.detail.trim()).map((item) => ({ ...item, detail: item.detail.trim() }));
  return { clientRequests: clean.length ? JSON.stringify(clean) : "", necesitaCliente: clean.map((item) => `${item.type}: ${item.detail}`).join("\n") };
}

/* Preproducción: todo lo que necesita el diseñador antes de recibir el pedido. */
export const PREPRODUCTION_FIELDS: { key: string; label: string; required?: boolean; video?: boolean; kind: "text" | "textarea" | "date"; hint?: string }[] = [
  { key: "preCopyFinal", label: "Copy definitivo", required: true, kind: "textarea" },
  { key: "preIndicaciones", label: "Indicaciones de diseño", required: true, kind: "textarea", hint: "Jerarquía, estilo, textos en placa y elementos obligatorios." },
  { key: "preDimensiones", label: "Dimensiones", required: true, kind: "text" },
  { key: "preWireframe", label: "Boceto", kind: "textarea", hint: "Orden de láminas o escenas. Puede ser un enlace." },
  { key: "preGuion", label: "Guion", video: true, kind: "textarea" },
  { key: "preReferencias", label: "Referencias visuales", kind: "textarea" },
  { key: "preMaterial", label: "Material fotográfico", kind: "textarea" },
  { key: "preRecursos", label: "Recursos y piezas del Design System", kind: "textarea" },
  { key: "fechaEntregaDiseno", label: "Entrega del diseño", kind: "date" },
];
export const FORMAT_DIMENSIONS: Record<string, string> = { Post: "1080 × 1350 px · 4:5", Publicación: "1080 × 1350 px · 4:5", Video: "1080 × 1920 px · 9:16", Carrusel: "1080 × 1350 px · hasta 10 láminas", Reel: "1080 × 1920 px · 9:16", "Video corto": "1080 × 1920 px · 9:16", "Post estático": "1080 × 1350 px · 4:5", Historia: "1080 × 1920 px · 9:16", Artículo: "Portada 1200 × 630 px", Newsletter: "600 px de ancho · cabecera 600 × 300 px", "Documento LinkedIn": "PDF 1080 × 1350 px" };
export const VIDEO_FORMATS = ["Reel", "Video corto", "Historia", "Video"];
export function preproductionChecklist(values: Record<string, string>) {
  const video = VIDEO_FORMATS.includes(values.formato);
  const items = PREPRODUCTION_FIELDS.filter((field) => !field.video || video).map((field) => ({ key: field.key, label: field.label, required: Boolean(field.required), done: Boolean(values[field.key]?.trim()) }));
  items.push({ key: "formato", label: "Formato y canal", required: true, done: pieceChannels(values).length > 0 && pieceChannels(values).every((channel) => Boolean(pieceFormats(values)[channel])) });
  const missing = items.filter((item) => item.required && !item.done).map((item) => item.label);
  return { items, done: items.filter((item) => item.done).length, total: items.length, missing, ready: missing.length === 0 };
}

export function contentTaskOwner(record: ModuleRecord, state = contentState(record)) {
  if(record.values.calendario)return teamRoles[productionRole({...record.values,estado:state})].name;
  const assigned = stageOwnersOf(record.values)[stageIdForState(state, record.values.returnState)];
  if (assigned) return assigned;
  if (["Revisión preliminar del cliente", "Aprobación final del cliente", "Información del cliente"].includes(state)) return record.values.clienteResponsable || "Cliente";
  if (state === "Producción de diseño" || (state === "Ajustes" && ["Revisión interna del diseño", "Aprobación final del cliente"].includes(record.values.returnState))) return record.values.disenador || "Diseñador por asignar";
  if (state === "Revisión interna de producción") return record.values.revisor || "Responsable de contenidos";
  return record.values.responsable || "Content Manager por asignar";
}
const ACTION_LABELS: Record<ContentAction, string> = {
  submit: "Enviar a revisión interna", "approve-internal": "Enviar al cliente", "approve-preliminary": "Aprobar propuesta", "request-changes": "Solicitar ajustes", resubmit: "Reenviar a revisión", "request-information": "Solicitar información al cliente", "provide-information": "Enviar información", "send-to-design": "Enviar a diseño", "deliver-design": "Marcar listo para revisión", "approve-design": "Solicitar aprobación final", "approve-final": "Aprobar pieza final", schedule: "Marcar programado",
};
export function getContentActions(record: ModuleRecord, role: ContentRole): { id: ContentAction; label: string }[] {
  const state = contentState(record);
  if(record.values.calendario)return productionActions(record.values,role);
  const allowed = (...roles: ContentRole[]) => role === "admin" || roles.includes(role);
  let actions: ContentAction[] = [];
  if (state === "Borrador" && allowed("pm", "content")) actions = ["submit"];
  // Revisión interna: la valida Project Manager (o administración); quien redactó no se aprueba a sí mismo.
  if (state === "Revisión interna de producción" && allowed("pm")) actions = ["approve-internal", "request-changes"];
  if (state === "Revisión preliminar del cliente" && allowed("client")) actions = ["approve-preliminary", "request-changes"];
  if (state === "Información del cliente" && allowed("client")) actions = ["provide-information"];
  if (state === "Ajustes") {
    const design = ["Revisión interna del diseño", "Aprobación final del cliente"].includes(record.values.returnState);
    if (design ? allowed("designer", "content", "pm") : allowed("content", "pm")) actions = ["resubmit"];
  }
  if (state === "Preproducción" && allowed("pm", "content")) actions = ["send-to-design"];
  if (state === "Producción de diseño" && allowed("designer")) actions = ["deliver-design"];
  if (state === "Revisión interna del diseño" && allowed("content", "pm")) actions = ["approve-design", "request-changes"];
  if (state === "Aprobación final del cliente" && allowed("client")) actions = ["approve-final", "request-changes"];
  if (state === "Aprobado" && allowed("content", "pm")) actions = ["schedule"];
  return actions.map((id) => ({ id, label: ACTION_LABELS[id] }));
}

/** El servidor y el editor aplican las mismas reglas para adjuntar un original. */
export function canUploadOriginal(record:ModuleRecord,role:ContentRole){
  const state=contentState(record);
  if(record.values.calendario)return (role==="admin"||role===productionRole(record.values))&&["Borrador","Producción de diseño","Ajustes"].includes(state);
  if(["admin","pm","content"].includes(role)&&(state==="Borrador"||state==="Preproducción"||state==="Ajustes"&&!isDesignReview(record)))return true;
  return getContentActions(record,role).some(({id})=>id==="deliver-design"||id==="resubmit"&&isDesignReview(record));
}

export function addContentComment(record: ModuleRecord, input: Omit<ContentComment, "id" | "at"> & { at?: string }): ModuleRecord {
  if (!input.text.trim() && !input.attachmentUrl && !input.attachmentId) throw new Error("Escribí un comentario o agregá un material.");
  if (input.attachmentUrl && !safeContentUrl(input.attachmentUrl)) throw new Error("El material debe tener un enlace HTTP o HTTPS válido.");
  const at = input.at || new Date().toISOString();
  const state = contentState(record);
  // Cada comentario queda asociado a la versión y a la instancia de revisión vigentes.
  const comment: ContentComment = { version: contentVersionLabel(record, state), stage: state, kind: reviewKind(state), ...input, text: input.text.trim(), at, id: `COMMENT-${at}-${contentComments(record).length}` };
  return { ...record, user: input.actor, updatedAt: at, values: { ...record.values, contentComments: JSON.stringify([...contentComments(record), comment]) }, history: [{ at, user: input.actor, text: input.visibility === "client" ? "Agregó un comentario compartido con el cliente" : "Agregó un comentario interno" }, ...record.history] };
}

export const CONTENT_FIELD_LABELS: Record<string, string> = {
  titulo: "título", eje: "eje", plan: "plan", idea: "idea", bajada: "bajada", objetivo: "objetivo", mensaje: "mensaje", cta: "CTA", copy: "copy", copysPorCanal: "copy por canal", canal: "canal", formato: "formato", canales: "canales", formatos: "formatos", wireframe: "boceto", fecha: "fecha", hora: "horario", referencia: "referencia", referencias: "referencias", materialNecesario: "material necesario", necesitaCliente: "pedidos al cliente", clientRequests: "pedidos al cliente", responsable: "responsable",
  preCopyFinal: "copy definitivo", preIndicaciones: "indicaciones de diseño", preDimensiones: "dimensiones", preWireframe: "boceto", preGuion: "guion", preReferencias: "referencias visuales", preMaterial: "material fotográfico", preRecursos: "recursos", fechaEntregaDiseno: "entrega del diseño",
};
/** Registra qué cambió entre dos versiones y, si el contenido estaba en ajustes, quién lo pidió. */
export function recordContentChange(before: ModuleRecord, values: Record<string, string>, actor: string, at: string): Record<string, string> {
  const fields = Array.from(new Set(Object.keys(CONTENT_FIELD_LABELS).filter((key) => (before.values[key] || "") !== (values[key] || "")).map((key) => CONTENT_FIELD_LABELS[key])));
  if (!fields.length) return values;
  const request = [...contentTransitions(before)].reverse().find((entry) => entry.action === "request-changes" || entry.action === "request-information");
  const pending = contentState(before) === "Ajustes" || (request && contentTransitions(before).at(-1)?.id === request.id);
  const change: ContentChange = { id: `CHANGE-${at}-${contentChanges(before).length}`, at, actor, version: contentVersionLabel(before), fields, ...(pending && request ? { requestedBy: request.actor, request: request.comment } : {}) };
  return { ...values, contentChanges: JSON.stringify([...contentChanges(before), change]) };
}

export type ContentActionContext = { actor: string; role: ContentRole; comment?: string; at?: string; taskId?: string; responsible?: string; patch?: Record<string, string> };
const PUBLIC_FIELDS = ["titulo", "eje", "idea", "bajada", "objetivo", "necesitaCliente", "clientRequests", "copy", "copysPorCanal", "cta", "canal", "formato", "canales", "formatos", "wireframe", "fecha", "hora", "referencia"];
export function applyContentAction(record: ModuleRecord, action: ContentAction, context: ContentActionContext): ModuleRecord {
  if (record.module !== "contenidos" || record.collection !== "piezas") throw new Error("El registro no es un contenido.");
  if (!getContentActions(record, context.role).some((option) => option.id === action)) throw new Error("La acción no está disponible para este estado y rol.");
  const from = contentState(record);
  const at = context.at || new Date().toISOString();
  // Only delivery/scheduling data may accompany an action. Reviewers cannot silently alter approved copy.
  const patchKeys = action === "deliver-design" || (action === "resubmit" && (!record.values.calendario||isDesignReview(record))) ? ["archivoDiseno", "version"] : action === "schedule" ? ["fecha", "hora", "enlaceMetricool"] : [];
  const patch = Object.fromEntries(Object.entries(context.patch || {}).filter(([key]) => patchKeys.includes(key)));
  const values = { ...record.values, ...patch };
  // Imported/legacy pieces may predate public snapshots. Freeze the currently
  // shared version before an adjustment sends them back into internal work.
  if (!values.clientSnapshot && ["Revisión preliminar del cliente", "Aprobación final del cliente", "Información del cliente"].includes(from)) {
    const fields = [...PUBLIC_FIELDS];
    if (from === "Aprobación final del cliente") fields.push("archivoDiseno", "version");
    values.clientSnapshot = JSON.stringify(Object.fromEntries(fields.map((key) => [key, record.values[key] || ""])));
  }
  const comment = context.comment?.trim() || "";
  let to: ContentState;
  switch (action) {
    case "submit": {
      const fields: Record<string, string> = { titulo: "título", eje: "eje temático", idea: "idea", copy: "copy" };
      const missing = Object.entries(fields).filter(([key]) => !values[key]?.trim()).map(([, label]) => label);
      if (missing.length) throw new Error(`Completá ${missing.join(", ")} antes de enviar a revisión.`);
      const channels = pieceChannels(values), formats = pieceFormats(values);
      // Canales anteriores (YouTube, Blog, Newsletter) se aceptan con su formato guardado.
      const problems = channelProblems(channels, formats).filter((problem) => problem.kind !== "unknown" || !formats[problem.channel || ""]);
      if (problems.length) throw new Error(problems[0].message);
      to = "Revisión interna de producción"; break;
    }
    case "approve-internal": to = "Revisión preliminar del cliente"; break;
    case "approve-preliminary":
      // La aprobación inicial abre la preproducción: se precargan los datos ya validados.
      values.preCopyFinal ||= values.copy || "";
      values.preDimensiones ||= pieceChannels(values).map((channel) => `${channel} · ${pieceFormats(values)[channel] || "formato a definir"}: ${isContentChannel(channel) ? formatDimensions(channel, pieceFormats(values)[channel]) : FORMAT_DIMENSIONS[pieceFormats(values)[channel]] || "a definir"}`).join("\n") || FORMAT_DIMENSIONS[values.formato] || "";
      values.preWireframe ||= sketchSummary(values);
      values.preReferencias ||= [values.referencia, values.referencias].filter(Boolean).join("\n");
      to = "Preproducción"; break;
    case "send-to-design": {
      const checklist = preproductionChecklist(values);
      if (!checklist.ready) throw new Error(`Completá ${checklist.missing.join(", ").toLowerCase()} antes de enviar a diseño.`);
      if(values.calendario){
        if(!values.preReferencias?.trim())throw Error("Dejá las referencias para el equipo creativo.");
        if(Object.values(pieceFormats(values)).some(f=>formatShape(f)==="video")&&!values.preGuion?.trim())throw Error("Incluí el guion del video.");
      }
      to = "Producción de diseño"; break;
    }
    case "request-changes":
      if (!comment) throw new Error("Explicá qué ajustes necesitás.");
      values.returnState = from;
      to = "Ajustes"; break;
    case "resubmit":
      // Every design change repeats internal design review, including a client's final rejection.
      to = ["Revisión interna del diseño", "Aprobación final del cliente"].includes(values.returnState) ? "Revisión interna del diseño" : "Revisión interna de producción";
      if (to === "Revisión interna del diseño" && !safeContentUrl(values.archivoDiseno)) throw new Error("Adjuntá un enlace válido a la versión del diseño.");
      // Un reenvío de diseño es siempre una versión nueva: si no se cambió el rótulo, se numera solo.
      // Así ningún comentario ni aprobación de la versión anterior queda pegado a la nueva.
      if (to === "Revisión interna del diseño" && (values.version || "") === (record.values.version || "")) values.version = nextDesignVersion(record);
      break;
    case "request-information":
      if (!comment) throw new Error("Indicá qué información falta.");
      if(values.calendario)values.infoHasta=dayAfter(todayIso(new Date(at)),3,true);
      values.informationReturnState = from;
      to = "Información del cliente"; break;
    case "provide-information":
      if (!comment) throw new Error("Detallá la información aportada o comentá el material adjunto.");
      to = CONTENT_STATES.includes(values.informationReturnState as ContentState) ? values.informationReturnState as ContentState : "Borrador";
      if (["Información del cliente", "Programado", "Publicada", "Aprobado"].includes(to)) to = "Borrador";
      break;
    case "deliver-design":
      if (!safeContentUrl(values.archivoDiseno)) throw new Error("Adjuntá un enlace HTTP o HTTPS al diseño antes de entregarlo.");
      to = "Revisión interna del diseño"; break;
    case "approve-design":
      if (!safeContentUrl(values.archivoDiseno)) throw new Error("Falta el archivo del diseño para pedir aprobación final.");
      to = "Aprobación final del cliente"; break;
    case "approve-final":
      if (!safeContentUrl(values.archivoDiseno)) throw new Error("La pieza necesita un enlace al diseño final.");
      to = "Aprobado"; break;
    case "schedule":
      if (!validContentDate(values.fecha) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(values.hora || "")) throw new Error("Completá una fecha y un horario de programación válidos.");
      if (values.enlaceMetricool && !safeContentUrl(values.enlaceMetricool)) throw new Error("Revisá el enlace de programación.");
      to = "Programado"; break;
  }
  if(values.calendario){
    if(to==="Revisión interna de producción"&&(!values.eje?.trim()||!values.idea?.trim()||!values.copy?.trim()))throw Error("Completá el eje, la idea y el copy antes de enviar al PM.");
    if(to==="Revisión interna de producción"&&pieceChannels(values).some(c=>!channelCopy(values,c).trim()))throw Error("Completá el copy de cada canal.");
    if(to==="Revisión interna del diseño"&&(!values.version?.trim()||values.version.length>30))throw Error("Ingresá una versión válida.");
    if(to==="Revisión interna del diseño")values.primeraEntrega ||= at;
    if(to==="Programado"){
      if("MES-"+values.fecha.slice(0,7)!==values.calendario)throw Error("La fecha debe pertenecer al calendario aprobado.");
      if(values.inicioMaximo)checkDates(values.inicioMaximo,values.finalMaximo,values.fecha);
    }
  }
  const nextBase = { ...record, values };
  const version = contentVersionLabel(nextBase, from);
  const transition: ContentTransition = { id: `TRANSITION-${at}-${contentTransitions(record).length}`, from, to, actor: context.actor, at, comment, responsible: context.responsible || contentTaskOwner(nextBase, to), taskId: context.taskId || `CONTENT-${record.client}-${record.id}`, action, version };
  values.estado = to;
  if (["approve-internal", "approve-design", "request-information"].includes(action)) {
    const publicFields = [...PUBLIC_FIELDS];
    if (action === "approve-design") publicFields.push("archivoDiseno", "version");
    values.clientSnapshot = JSON.stringify(Object.fromEntries(publicFields.map((key) => [key, values[key] || ""])));
  }
  if(values.calendario&&["approve-internal","approve-design","request-information"].includes(action)){
    const snapshot=JSON.parse(values.clientSnapshot);
    delete snapshot.wireframe;
    snapshot.borradorPublico=clientDraft(values);
    values.clientSnapshot=JSON.stringify(snapshot);
  }
  values.contentTransitions = JSON.stringify([...contentTransitions(record), transition]);
  values.tareaId = transition.taskId;
  if (action === "approve-preliminary") { values.preliminaryApprovedAt = at; values.preliminaryApprovedVersion = version; }
  if (action === "approve-final") { values.finalApprovedAt = at; values.finalApprovedVersion = version; }
  if (["request-changes", "resubmit"].includes(action)) { delete values.finalApprovedAt; delete values.finalApprovedVersion; }
  const next: ModuleRecord = { ...record, user: context.actor, updatedAt: at, values, history: [{ at, user: context.actor, text: `${from} → ${to}${comment ? ` · ${comment}` : ""} · ${transition.taskId}` }, ...record.history] };
  // El comentario de una transición pertenece a la versión revisada (no a la siguiente).
  if (comment) return addContentComment(next, { actor: context.actor, at, text: comment, visibility: context.role === "client" || (action === "request-information"&&!values.calendario) ? "client" : "internal", version, stage: from, kind: reviewKind(from, action) });
  return next;
}

export function validContentDate(date?: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return false;
  const parsed = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date;
}

export function ideaToContentValues(idea: ModuleRecord, initial: Record<string, string> = {}) {
  return { titulo: idea.values.idea || "", idea: idea.values.detalle || idea.values.idea || "", eje: idea.values.eje || "", referencia: idea.values.url || "", ideaId: idea.id, origen: idea.values.origen || "Equipo", sourceBenchmarkBrandId: idea.values.sourceBenchmarkBrandId || "", sourceBenchmarkItemId: idea.values.sourceBenchmarkItemId || "", capturaReferencia: idea.values.captura || "", ...initial, estado: "Borrador" };
}

/** Próximo rótulo de versión de diseño (v1, v2, …) según las entregas registradas. */
export function nextDesignVersion(record: ModuleRecord) {
  const deliveries = contentTransitions(record).filter((entry) => entry.action === "deliver-design" || (entry.action === "resubmit" && entry.to === "Revisión interna del diseño")).length;
  const labelled = Number(/^v(\d+)$/i.exec(record.values.version || "")?.[1]) || 0;
  return `v${Math.max(deliveries, labelled, 1) + 1}`;
}

/* ───────── Aprobaciones atadas a la versión ─────────
 * Cada aprobación queda registrada en su transición con la versión revisada. Una aprobación vale
 * solo para esa versión: si después cambia la propuesta (Propuesta vN+1) o el diseño (Diseño vN+1),
 * o si se pidieron ajustes sobre esa misma versión, deja de contar para la versión vigente. */
export type ContentApprovalKind = "internal-proposal" | "client-proposal" | "internal-design" | "client-final";
export const APPROVAL_STEPS: { kind: ContentApprovalKind; action: ContentAction; label: string; who: string; phase: "proposal" | "design" }[] = [
  { kind: "internal-proposal", action: "approve-internal", label: "Revisión interna de la propuesta", who: "PM", phase: "proposal" },
  { kind: "client-proposal", action: "approve-preliminary", label: "Validación de la propuesta con el cliente", who: "Cliente", phase: "proposal" },
  { kind: "internal-design", action: "approve-design", label: "Revisión interna del diseño", who: "Responsable de Contenidos", phase: "design" },
  { kind: "client-final", action: "approve-final", label: "Aprobación final del cliente", who: "Cliente", phase: "design" },
];
export type ContentApproval = { id: string; kind: ContentApprovalKind; label: string; actor: string; at: string; version: string; comment: string; valid: boolean; reason?: string };
export function currentProposalVersion(record: ModuleRecord) {
  return `Propuesta v${proposalVersion(record)}`;
}
export function currentDesignVersion(record: ModuleRecord) {
  return `Diseño ${record.values.version || "v1"}`;
}
export function contentApprovals(record: ModuleRecord): ContentApproval[] {
  const transitions = contentTransitions(record);
  return transitions.flatMap((entry, index) => {
    const step = APPROVAL_STEPS.find((item) => item.action === entry.action);
    if (!step) return [];
    const version = entry.version || (step.phase === "proposal" ? "Propuesta v1" : "Diseño v1");
    const current = step.phase === "proposal" ? currentProposalVersion(record) : currentDesignVersion(record);
    const rejected = transitions.slice(index + 1).some((later) => later.action === "request-changes" && (later.version || "") === version);
    const valid = version === current && !rejected;
    const reason = version !== current ? `Corresponde a ${version}; la versión vigente es ${current}.` : rejected ? `Después se pidieron ajustes sobre ${version}.` : undefined;
    return [{ id: entry.id, kind: step.kind, label: step.label, actor: entry.actor, at: entry.at, version, comment: entry.comment, valid, reason }];
  });
}
/** Aprobación vigente (de la versión actual) para un paso, si existe. */
export function validApproval(record: ModuleRecord, kind: ContentApprovalKind) {
  return contentApprovals(record).filter((item) => item.kind === kind && item.valid).at(-1);
}

/* ───────── Programación y publicación ─────────
 * Metricool no está conectado: una fecha guardada en Avans nunca se presenta como programación
 * confirmada por el proveedor, y nada se muestra como publicado sin evidencia. */
export type ContentScheduleKind = "none" | "planned" | "local" | "confirmed" | "published-unverified" | "published";
export type ContentSchedule = { kind: ContentScheduleKind; label: string; short: string; detail: string };
export function contentSchedule(record: ModuleRecord): ContentSchedule {
  const state = contentState(record);
  const v = record.values;
  const when = v.fecha ? `${v.fecha}${v.hora ? ` · ${v.hora}` : ""}` : "";
  if (state === "Publicada") {
    if (v.publicacionProveedor === "metricool" && v.publicacionProveedorId && safeContentUrl(v.publicacionUrl)) return { kind: "published", label: "Publicación verificada por Metricool", short: "Publicada", detail: when };
    return { kind: "published-unverified", label: "Publicación sin verificar", short: "Sin verificar", detail: v.registroPublicacion || "Registrada a mano. No hay evidencia de la publicación: Metricool no está conectado." };
  }
  if (state === "Programado") {
    if (v.programacionProveedor === "metricool" && v.programacionProveedorId) return { kind: "confirmed", label: "Programación confirmada por Metricool", short: "Confirmada", detail: when };
    return { kind: "local", label: "Programación local", short: "Prog. local", detail: `${when ? `${when} · ` : ""}registrada en Avans por el equipo. Metricool no la confirmó (no conectado).` };
  }
  if (v.fecha) return { kind: "planned", label: "Fecha prevista", short: "Prevista", detail: `${when} · todavía no está programada.` };
  return { kind: "none", label: "Sin fecha", short: "Sin fecha", detail: "Asignale una fecha prevista desde la propuesta." };
}

/* Materiales vinculados desde «Archivos y documentos»: solo referencias, nunca copias. */
export type LinkedMaterial = { id: string; at: string; by: string };
export const MATERIALS_FIELD = "materialesVinculados";
export function linkedMaterials(values: Record<string, string>): LinkedMaterial[] {
  return readArray<LinkedMaterial>(values[MATERIALS_FIELD]).filter((item) => item && typeof item.id === "string" && Boolean(item.id));
}

/** Resumen en texto del boceto guardado (para la preproducción y el pedido de diseño). */
export function wireframeSummary(raw?: string) {
  try {
    const parsed = JSON.parse(raw || "null") as { channel?: string; format?: string; frames?: { title?: string; text?: string; visual?: string; layout?:Layout; duration?:string }[] } | null;
    if (!parsed || !Array.isArray(parsed.frames) || !parsed.frames.length) return "";
    return [`${parsed.channel || ""} · ${parsed.format || ""}`.trim(), ...parsed.frames.map((frame, index) => `${index + 1}. ${[frame.layout ? layoutNames[frame.layout] : "", frame.duration, frame.title, frame.text, frame.visual ? `Visual: ${frame.visual}` : ""].filter(Boolean).join(" — ")}`)].join("\n");
  } catch { return ""; }
}

/** El pedido de diseño conserva el texto de todos los canales activos. */
export function sketchSummary(values:Record<string,string>){
  const formats=pieceFormats(values);
  return pieceChannels(values).map(channel=>{
    const sketch=wireframeFor(values,channel,formats[channel]);
    return sketch?wireframeSummary(JSON.stringify(sketch)):"";
  }).filter(Boolean).join("\n\n");
}

// Esta lista blanca también sirve para copiar la propuesta sin notas privadas.
export function clientDraft(v:Record<string,string>){
  return [v.titulo,v.idea,...pieceChannels(v).map(channel=>{
    const format=pieceFormats(v)[channel];
    const frames=wireframeFor(v,channel,format)?.frames||[];
    return [channel+" · "+format,channelCopy(v,channel),...frames.map((f,i)=>[String(i+1)+".",f.title,f.text].join(" ").trim())].filter(Boolean).join("\n");
  }),safeContentUrl(v.referencia)?v.referencia:""].filter(Boolean).join("\n\n");
}
