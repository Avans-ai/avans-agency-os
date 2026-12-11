"use client";

/* Ficha del contenido a ancho completo, en dos columnas.
 *   Izquierda: vista previa por canal, copy editable, Mejorar con IA, wireframe y revisión
 *   inteligente.
 *   Derecha: línea de tiempo vertical de validación. Cada etapa muestra rol, persona, estado,
 *   fecha, notas y decisiones. Solo se ofrecen las acciones que el rol puede ejecutar.
 * Las etapas y responsables salen de Lineamientos > Operación. Ninguna etapa se saltea y ningún
 * cambio se aprueba solo. */
/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useState } from "react";
import type { OsClient } from "../os-data";
import { useOsStore } from "../os-store";
import { previewActor } from "../preview-roles";
import { useUnsavedChanges } from "../navigation/back";
import { buttonClass } from "../ui";
import s from "../os.module.css";
import { actionNeedsAudit, auditGate, withAuditRun, type AuditFinding } from "./content-audit";
import { CHANNEL_COPY_LIMIT, pieceChannels, pieceFormats } from "./content-channels";
import { HistoryTab, PreproductionTab, workflowRole } from "./content-detail";
import { MaterialLinks } from "./content-materials";
import { ContentPieceForm } from "./content-piece-form";
import { ContentReview } from "./content-piece-review";
import { WireframeEditor } from "./content-piece-wireframe";
import { AxisTag, ChannelChip, ScheduleTag, StagePill, useContentThumbs } from "./content-ui";
import { CONTENT_STAGES, STAGE_ROLE_LABEL, contentComments, contentState, contentTransitions, contentVersionLabel, currentDesignVersion, getContentActions, isDesignReview, preproductionChecklist, safeContentUrl, stageIdForState, stageIndex, stageOwnersOf, type ContentAction, type ContentState } from "./content-workflow";
import { readWireframe } from "./content-wireframe";
import { formatDateTime } from "./module-ui";
import { useModuleRecords } from "./store";
import type { ModuleRecord } from "./types";
import { useContentAi, type AiMeta, type AiProposal } from "./use-content-ai";
import { useContentGuidelinesDoc } from "./use-content-guidelines";
import { aiRuns, useContentOperations, type AiRunEntry } from "./use-content-operations";
import o from "./content-ops.module.css";

const CONTENT_ROLES = ["admin", "pm", "content", "operativo"];
const ACTION_TEXT: Record<ContentAction, string> = {
  submit: "Envió a revisión interna", "approve-internal": "Aprobó internamente y envió al cliente", "approve-preliminary": "Aprobó la propuesta", "request-changes": "Pidió ajustes", resubmit: "Reenvió a revisión",
  "request-information": "Pidió información al cliente", "provide-information": "Envió la información", "send-to-design": "Envió a diseño", "deliver-design": "Marcó la pieza lista para revisión",
  "approve-design": "Aprobó la pieza y pidió la aprobación final", "approve-final": "Aprobó la pieza final", schedule: "Registró la programación",
};
const DESIGN_REVIEW_STATES: string[] = ["Revisión interna del diseño", "Aprobación final del cliente"];
const failedRunId = () => `AI-${Date.now().toString(36)}`;
const TONES = ["Más cercano", "Más formal", "Más breve", "Más inspirador", "Más directo"];
const aiEntry = (meta: AiMeta, action: string, actor: string): AiRunEntry => ({ id: meta.runId, at: meta.at, actor, action, provider: meta.provider, model: meta.model, status: "ok", inputTokens: meta.usage?.inputTokens, outputTokens: meta.usage?.outputTokens, durationMs: meta.durationMs, loggedOnServer: meta.loggedOnServer });

export function ContentPieceView({ client, record, editable, onClose }: { client: OsClient; record: ModuleRecord; editable: boolean; onClose: () => void }) {
  const { role, notify } = useOsStore();
  const { data } = useModuleRecords(client.slug, "contenidos", ["piezas", "ejes"]);
  const { data: designData } = useModuleRecords(client.slug, "diseno-marca", ["trabajos"]);
  const thumbs = useContentThumbs(client);
  const operations = useContentOperations(client);
  const guidelines = useContentGuidelinesDoc(client);
  const pieces = (data.piezas || []).filter((item) => item.client === client.slug);
  const axes = (data.ejes || []).filter((item) => item.client === client.slug);
  const ai = useContentAi(client, guidelines, { pieces, axes });
  const v = record.values;
  const state = contentState(record);
  const channels = pieceChannels(v);
  const formats = pieceFormats(v);
  const designReturn = state === "Ajustes" && isDesignReview(record);
  const contentRole = CONTENT_ROLES.includes(role);
  const canEdit = editable && contentRole && (state === "Borrador" || (state === "Ajustes" && !designReturn));
  const canWireframe = editable && contentRole && (["Borrador", "Preproducción"].includes(state) || (state === "Ajustes" && !designReturn));
  const designRequest = (designData.trabajos || []).find((item) => item.values.contenidoId === record.id);
  const readiness = preproductionChecklist(v);

  const [tab, setTab] = useState(channels[0] || "");
  const [copy, setCopy] = useState(v.copy || "");
  const [pendingAi, setPendingAi] = useState<AiRunEntry | undefined>();
  const [proposals, setProposals] = useState<{ action: string; list: AiProposal[]; notes: string[]; entry: AiRunEntry; finding?: string } | null>(null);
  const [aiBusy, setAiBusy] = useState("");
  const [aiError, setAiError] = useState("");
  const [tone, setTone] = useState(TONES[0]);
  const [auditing, setAuditing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [preDirty, setPreDirty] = useState(false);
  const copyDirty = canEdit && copy !== (v.copy || "");
  useUnsavedChanges(`content-copy:${record.id}`, copyDirty || preDirty);
  const actor = previewActor(role);
  const active = channels.includes(tab) ? tab : channels[0] || "";
  const limit = CHANNEL_COPY_LIMIT[active];
  const wire = readWireframe(v.wireframe);
  const thumb = thumbs(record.id);
  const aiReady = Boolean(ai.status?.configured);

  async function askAi(action: "copy" | "improve" | "variants" | "tone", options: Parameters<typeof ai.propose>[2] = {}, finding?: string) {
    if (!aiReady) { setAiError(ai.status?.reason || "La IA no está configurada en el servidor."); return; }
    if (copyDirty) { setAiError("Guardá o descartá el copy editado antes de pedir propuestas: la IA trabaja sobre la versión guardada."); return; }
    setAiBusy(action); setAiError("");
    try {
      const { result, meta } = await ai.propose(action, record, { channel: active, format: formats[active], ...options });
      setProposals({ action, list: result.proposals, notes: result.notes, entry: aiEntry(meta, action, actor), finding });
    } catch (error) {
      const message = error instanceof Error ? error.message : "La IA no respondió.";
      setAiError(message);
      operations.logAiRun(record, { id: failedRunId(), at: new Date().toISOString(), actor, action, provider: ai.status?.provider || "", model: ai.status?.model || "", status: "error", note: message.slice(0, 200) });
    } finally { setAiBusy(""); }
  }
  function applyProposal(proposal: AiProposal) {
    if (!proposals) return;
    setCopy(proposal.copy);
    setPendingAi({ ...proposals.entry, note: proposal.label });
    setProposals(null);
    notify("Propuesta cargada en el editor. Revisala y guardala si estás de acuerdo.");
  }
  function discardProposals() {
    if (proposals) operations.logAiRun(record, { ...proposals.entry, applied: false, note: "Propuestas descartadas" });
    setProposals(null);
  }
  function saveCopy() {
    if (operations.saveCopy(record, copy, pendingAi)) setPendingAi(undefined);
  }
  async function runAudit() {
    if (copyDirty) { notify("Guardá el copy antes de revisar: la revisión se hace sobre la versión guardada.", "error"); return null; }
    setAuditing(true);
    try {
      const run = await ai.audit(record, actor);
      operations.recordAudit(record, run);
      return run;
    } finally { setAuditing(false); }
  }
  async function act(action: ContentAction, extra: { comment: string; patch: Record<string, string> }) {
    if (copyDirty) { notify("Guardá o descartá el copy editado antes de avanzar.", "error"); return false; }
    let audit;
    if (actionNeedsAudit(action, isDesignReview(record))) {
      // Si la última revisión corresponde al contenido vigente, se usa; si no, se corre una nueva.
      const gate = auditGate(record.values);
      if (gate.status === "missing" || gate.status === "stale") {
        setAuditing(true);
        try { audit = await ai.audit(record, actor); } finally { setAuditing(false); }
        const next = auditGate(withAuditRun(record.values, audit));
        if (next.status !== "ok") {
          operations.recordAudit(record, audit);
          notify(`${next.status === "blocked" ? next.message : "No se pudo validar el contenido."} Revisá las observaciones antes de enviar.`, "error");
          document.getElementById(`review-${record.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
          return false;
        }
      } else if (gate.status === "blocked") {
        notify(`${gate.message} Corregí el contenido o registrá una excepción autorizada.`, "error");
        document.getElementById(`review-${record.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
        return false;
      }
    }
    return operations.transition(record, action, { comment: extra.comment, patch: extra.patch, audit, owners: guidelines.ownerValues() });
  }

  return <div className={o.view}>
    <header className={o.viewHead}>
      <button type="button" className={buttonClass("ghost", true)} onClick={onClose}>← Volver al calendario</button>
      <div className={o.viewTitle}>
        <h2>{v.titulo || "Contenido sin título"}</h2>
        <div className={o.chipRow}><StagePill state={state} /><ScheduleTag record={record} /><span className={o.muted}>{contentVersionLabel(record)}</span>{record.source === "demo" ? <span className={o.tag}>Ejemplo</span> : null}<span className={o.code} title="Código interno">{record.id}</span></div>
      </div>
      {canEdit ? <button type="button" className={buttonClass("secondary", true)} onClick={() => setEditing(true)}>Editar datos</button> : null}
    </header>

    <div className={o.detailGrid}>
      <div className={o.mainCol}>
        <section className={o.card} aria-label="Vista previa">
          {channels.length > 1 ? <div className={o.tabs} role="tablist" aria-label="Canal de la vista previa">{channels.map((channel) => <button key={channel} type="button" role="tab" aria-selected={active === channel} onClick={() => setTab(channel)}><ChannelChip channel={channel} label /><small>{formats[channel] || "Sin formato"}</small></button>)}</div> : null}
          <div className={o.preview}>
            <article className={o.phone} data-aspect={wire?.aspect || (/(Reel|Historia|Video)/.test(formats[active] || "") ? "9:16" : "4:5")} aria-label={`Vista previa en ${active || "canal a definir"}`}>
              <header><ChannelChip channel={active} /><strong>{client.name}</strong><small>{formats[active] || "Formato a definir"}</small></header>
              <div className={o.media}>{thumb ? <img src={thumb} alt={`Pieza de ${v.titulo}`} /> : wire?.frames[0] ? <div className={o.mediaWire}><span>Wireframe · {wire.frames.length} {wire.frames.length === 1 ? "cuadro" : "cuadros"}</span><strong>{wire.frames[0].title}</strong><small>{wire.frames[0].text}</small></div> : <div className={o.mediaEmpty}>Pieza pendiente de diseño</div>}</div>
              <p className={o.previewCopy}>{v.copy || <span className={o.muted}>Copy pendiente.</span>}</p>
              {safeContentUrl(v.archivoDiseno) ? <a className={s.link} href={v.archivoDiseno} target="_blank" rel="noreferrer">Abrir pieza {v.version || ""}</a> : null}
            </article>
            <dl className={o.facts}>
              <div><dt>Canales y formatos</dt><dd className={o.chipRow}>{channels.length ? channels.map((channel) => <span key={channel} className={o.tag}><ChannelChip channel={channel} /> {channel} · {formats[channel] || "sin formato"}</span>) : "Sin canal"}</dd></div>
              <div><dt>Eje temático</dt><dd><AxisTag axes={axes} id={v.eje} /></dd></div>
              <div><dt>Idea o concepto</dt><dd>{v.idea || "Sin completar"}</dd></div>
              <div><dt>Fecha prevista</dt><dd>{v.fecha || "Sin fecha"}{v.hora ? ` · ${v.hora}` : ""}</dd></div>
              {safeContentUrl(v.referencia) ? <div><dt>Referencia</dt><dd><a className={s.link} href={v.referencia} target="_blank" rel="noreferrer">Abrir referencia</a></dd></div> : null}
            </dl>
          </div>
        </section>

        <section className={o.card} aria-labelledby={`copy-${record.id}`}>
          <header className={o.cardHead}><div><h3 id={`copy-${record.id}`}>Copy</h3><p className={o.muted}>{v.copyOrigen ? `Última versión: ${v.copyOrigen}` : "Escribilo a mano o pedí un primer borrador a la IA."}</p></div></header>
          {canEdit ? <>
            <textarea className={`${s.input} ${o.copyArea}`} aria-label="Copy del contenido" rows={7} maxLength={5000} value={copy} onChange={(event) => setCopy(event.target.value)} />
            <div className={o.copyFoot}><small data-over={limit && copy.length > limit ? "true" : undefined}>{copy.length} caracteres{limit ? ` · límite de ${active}: ${limit.toLocaleString("es-AR")}` : ""}</small>{pendingAi ? <small>Propuesta de IA cargada · se guarda como revisada por vos</small> : null}</div>
            <div className={o.actions}><button type="button" className={buttonClass("primary", true)} disabled={!copyDirty} onClick={saveCopy}>Guardar copy</button>{copyDirty ? <button type="button" className={buttonClass("ghost", true)} onClick={() => { setCopy(v.copy || ""); setPendingAi(undefined); }}>Descartar cambios</button> : null}</div>
          </> : <p className={o.copyRead}>{v.copy || "Sin copy."}</p>}

          <div className={o.aiBox} aria-label="Mejorar con IA">
            <div className={o.aiHead}><strong>Mejorar con IA</strong><small className={o.muted}>{ai.status === null ? "Consultando el servicio…" : aiReady ? `${ai.status.provider} · ${ai.status.model} · contexto solo de ${client.name}` : `No disponible: ${ai.status.reason}`}</small></div>
            {canEdit ? <div className={o.actions}>
              <button type="button" className={buttonClass("secondary", true)} disabled={!aiReady || Boolean(aiBusy)} onClick={() => askAi("copy")}>{aiBusy === "copy" ? "Generando…" : "Primer borrador"}</button>
              <button type="button" className={buttonClass("secondary", true)} disabled={!aiReady || Boolean(aiBusy) || !(v.copy || v.idea)} onClick={() => askAi("improve")}>{aiBusy === "improve" ? "Mejorando…" : "Mejorar"}</button>
              <button type="button" className={buttonClass("secondary", true)} disabled={!aiReady || Boolean(aiBusy) || !(v.copy || v.idea)} onClick={() => askAi("variants")}>{aiBusy === "variants" ? "Generando…" : "Alternativas y titulares"}</button>
              <span className={o.toneGroup}><select className={s.input} aria-label="Tono" value={tone} onChange={(event) => setTone(event.target.value)}>{TONES.map((item) => <option key={item}>{item}</option>)}</select><button type="button" className={buttonClass("secondary", true)} disabled={!aiReady || Boolean(aiBusy) || !(v.copy || v.idea)} onClick={() => askAi("tone", { tone })}>{aiBusy === "tone" ? "Ajustando…" : "Ajustar tono"}</button></span>
            </div> : <p className={o.muted}>{contentRole ? "El copy se edita en Redacción o en Ajustes de la propuesta." : "Tu rol no edita el copy."}</p>}
            {aiError ? <p role="alert" className={s.fieldError}>{aiError}</p> : null}
            {proposals ? <div className={o.proposals} aria-live="polite">
              {proposals.list.map((proposal, index) => <article key={index} className={o.proposal}>
                <header><strong>{proposal.label}</strong>{proposal.headline ? <span>Titular: {proposal.headline}</span> : null}</header>
                <p className={o.proposalCopy}>{proposal.copy}</p>
                <p className={o.muted}>{proposal.explanation}</p>
                {proposal.changes.length ? <ul className={o.changes}>{proposal.changes.map((change, position) => <li key={position}><strong>{change.what}</strong> — {change.why}{change.rule ? <small> · {change.rule}</small> : null}</li>)}</ul> : null}
                <button type="button" className={buttonClass("primary", true)} onClick={() => applyProposal(proposal)}>Usar esta versión</button>
              </article>)}
              {proposals.notes.length ? <ul className={o.plainList}>{proposals.notes.map((note) => <li key={note}>{note}</li>)}</ul> : null}
              <div className={o.actions}><small className={o.muted}>{proposals.entry.provider} · {proposals.entry.model} · {proposals.entry.durationMs} ms{proposals.entry.loggedOnServer ? " · registrado en el servidor" : ""}</small><button type="button" className={buttonClass("ghost", true)} onClick={discardProposals}>Descartar propuestas</button></div>
            </div> : null}
          </div>
        </section>

        <WireframeEditor key={`${record.id}-${v.wireframe?.length || 0}`} record={record} channels={channels} formats={formats} editable={canWireframe} guidelines={guidelines} ai={ai} onSave={(wireframe, entry) => operations.saveWireframe(record, wireframe, entry)} onLog={(entry) => operations.logAiRun(record, entry)} />

        <ContentReview record={record} editable={editable && contentRole} running={auditing} aiReady={aiReady && canEdit} aiReason={aiReady ? "El copy se corrige en Redacción o Ajustes." : ai.status?.reason} guidelines={guidelines}
          onRun={() => { void runAudit(); }}
          onResolveWithAi={(finding: AuditFinding) => { if (!canEdit) { notify("El copy se corrige en Redacción o Ajustes.", "error"); return; } void askAi("improve", { findings: [{ element: finding.element, rule: finding.rule, reason: finding.reason, recommendation: finding.recommendation }] }, finding.id); document.getElementById(`copy-${record.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
          onResolution={({ auditId, finding, how, note, learning }) => {
            if (!operations.recordResolution(record, { auditId, findingId: finding.id, how, note, learning })) return;
            if (learning !== "puntual") guidelines.addLearning({ kind: learning, text: note.trim() || finding.recommendation, rule: finding.rule, field: finding.field, contentId: record.id, contentTitle: v.titulo, auditId, findingId: finding.id });
            notify(learning === "puntual" ? "Resolución registrada" : "Resolución registrada · el aprendizaje queda pendiente de revisión en Lineamientos", "success");
          }}
          onException={(auditId, justification) => operations.registerException(record, auditId, justification)} />

        {["Preproducción", "Producción de diseño", "Información del cliente"].includes(state) ? <section className={o.card} aria-label="Coordinación de producción"><header className={o.cardHead}><div><h3>Coordinación de producción</h3><p className={o.muted}>Lo que Diseño necesita para producir la pieza final.</p></div>{state === "Preproducción" ? <span className={o.tag} role="status">{readiness.done}/{readiness.total} listo{readiness.missing.length ? ` · falta: ${readiness.missing.join(", ").toLowerCase()}` : " · listo para diseño"}</span> : null}</header><PreproductionTab key={record.updatedAt} client={client} record={record} editable={editable && contentRole && state !== "Información del cliente"} designRequest={designRequest} onDirty={setPreDirty} /></section> : null}

        {/* Referencias del repositorio de Archivos y documentos: se vinculan, no se piden ni se copian. */}
        <div className={o.card}><MaterialLinks client={client} record={record} canLink={editable && contentRole} /></div>

        <details className={o.card}><summary className={o.summary}>Historial completo y uso de IA</summary>
          <HistoryTab record={record} />
          {aiRuns(v).length ? <><h4>Ejecuciones de IA · {aiRuns(v).length}</h4><ol className={o.plainList}>{[...aiRuns(v)].reverse().map((entry) => <li key={`${entry.id}-${entry.at}`}>{formatDateTime(entry.at)} · {entry.actor} · {entry.action} · {entry.provider || "—"} {entry.model} · {entry.status === "ok" ? entry.applied ? "aplicada tras revisión" : entry.applied === false ? "descartada" : "generada" : "error"}{entry.inputTokens ? ` · ${entry.inputTokens}/${entry.outputTokens} tokens` : ""}{entry.note ? ` · ${entry.note}` : ""}</li>)}</ol></> : null}
        </details>
      </div>

      <aside className={o.sideCol} aria-label="Validación">
        <ValidationTimeline client={client} record={record} editable={editable} guidelines={guidelines.assignments} busy={auditing} onAct={act} designRequest={designRequest} />
      </aside>
    </div>
    {editing ? <ContentPieceForm client={client} title="Editar contenido" submitLabel="Guardar cambios" initial={v} axes={axes} onClose={() => setEditing(false)} onSave={(values) => { if (operations.saveDraft(values, record)) { setEditing(false); notify("Contenido actualizado", "success"); } }} /> : null}
  </div>;
}

type Assignments = ReturnType<typeof useContentGuidelinesDoc>["assignments"];
function ValidationTimeline({ client, record, editable, guidelines, busy, onAct, designRequest }: { client: OsClient; record: ModuleRecord; editable: boolean; guidelines: Assignments; busy: boolean; onAct: (action: ContentAction, extra: { comment: string; patch: Record<string, string> }) => Promise<unknown> | unknown; designRequest?: ModuleRecord }) {
  const { role } = useOsStore();
  const operations = useContentOperations(client);
  const state = contentState(record);
  const currentStage = stageIdForState(state, record.values.returnState);
  const currentIndex = stageIndex(currentStage);
  const owners = stageOwnersOf(record.values);
  const transitions = contentTransitions(record);
  const comments = contentComments(record).filter((entry) => !transitions.some((item) => item.at === entry.at && item.actor === entry.actor));
  const actions = editable ? getContentActions(record, workflowRole(role)) : [];
  const [comment, setComment] = useState("");
  const [visibility, setVisibility] = useState<"internal" | "client">("internal");
  const [designUrl, setDesignUrl] = useState(record.values.archivoDiseno || "");
  const [version, setVersion] = useState(record.values.version || "v1");
  const [date, setDate] = useState(record.values.fecha || "");
  const [time, setTime] = useState(record.values.hora || "");
  const designAction = actions.some((action) => action.id === "deliver-design") || (state === "Ajustes" && isDesignReview(record) && actions.length > 0);
  const scheduling = actions.some((action) => action.id === "schedule");
  useUnsavedChanges(`content-timeline:${record.id}`, Boolean(comment.trim()));
  const stageOf = (value: string) => stageIdForState(value as ContentState);
  // Un reenvío desde Ajustes pertenece a Diseño si vuelve a la revisión de la pieza.
  const transitionStage = (item: (typeof transitions)[number]) => item.from === "Ajustes" ? (DESIGN_REVIEW_STATES.includes(item.to) ? "diseno" : "redaccion") : stageOf(item.from);
  const finished = state === "Programado" || state === "Publicada";

  async function run(action: ContentAction) {
    const patch: Record<string, string> = action === "schedule" ? { fecha: date, hora: time } : designAction ? { archivoDiseno: designUrl, version } : {};
    if (await onAct(action, { comment, patch })) setComment("");
  }

  return <section className={o.timelineCard} aria-labelledby={`timeline-${record.id}`}>
    <h3 id={`timeline-${record.id}`}>Validación</h3>
    <ol className={o.timeline}>{CONTENT_STAGES.map((stage, index) => {
      const status = finished && index === CONTENT_STAGES.length - 1 ? "done" : index < currentIndex ? "done" : index === currentIndex ? "current" : "pending";
      const person = owners[stage.id] || guidelines[stage.id]?.owner || "Sin asignar";
      const validators = guidelines[stage.id]?.validators || [];
      const events = transitions.filter((item) => transitionStage(item) === stage.id);
      const notes = comments.filter((entry) => entry.stage && stageOf(entry.stage) === stage.id);
      const done = events.at(-1);
      return <li key={stage.id} className={o.stage} data-status={status} aria-current={status === "current" ? "step" : undefined}>
        <span className={o.dot} aria-hidden="true">{status === "done" ? "✓" : index + 1}</span>
        <div className={o.stageBody}>
          <div className={o.stageHead}><strong>{stage.label}</strong><span className={o.stageState}>{status === "done" ? "Completada" : status === "current" ? state : "Pendiente"}</span></div>
          <small className={o.muted}>{STAGE_ROLE_LABEL[stage.role]} · {person}{validators.length ? ` · valida: ${validators.join(", ")}` : ""}</small>
          {done ? <small className={o.muted}>{formatDateTime(done.at)}</small> : null}
          {status === "current" ? <p className={o.stageDoes}>{stage.does}</p> : null}
          {events.length || notes.length ? <ul className={o.events}>
            {events.map((item) => <li key={item.id} data-action={item.action}><strong>{item.actor}</strong> {ACTION_TEXT[item.action] || item.action} <small>· {formatDateTime(item.at)}{item.version ? ` · ${item.version}` : ""}</small>{item.comment ? <q>{item.comment}</q> : null}</li>)}
            {notes.map((entry) => <li key={entry.id} data-action="comment"><strong>{entry.actor}</strong> comentó <small>· {formatDateTime(entry.at)} · {entry.visibility === "client" ? "compartido con el cliente" : "interno"}</small><q>{entry.text}</q>{safeContentUrl(entry.attachmentUrl) ? <a className={s.link} href={entry.attachmentUrl} target="_blank" rel="noreferrer">{entry.attachmentName || "Material"}</a> : null}</li>)}
          </ul> : null}
          {status === "current" && editable ? <div className={o.stageActions}>
            {designAction ? <div className={o.fieldGrid}><label>Enlace a la pieza<input className={s.input} type="url" value={designUrl} onChange={(event) => setDesignUrl(event.target.value)} placeholder="https://…" /></label><label>Versión<input className={s.input} value={version} onChange={(event) => setVersion(event.target.value)} /></label>{state === "Ajustes" ? <small className={o.muted}>Lo aprobado sobre {currentDesignVersion(record)} no vale para una versión nueva.</small> : null}{designRequest ? <Link className={s.link} href={`/v2/clientes/${client.slug}/diseno-marca?seccion=trabajos&registro=${designRequest.id}`}>Abrir el pedido de diseño</Link> : null}</div> : null}
            {scheduling ? <div className={o.fieldGrid}><label>Fecha<input className={s.input} type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label><label>Hora<input className={s.input} type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label><small className={o.muted}>Se registra en Avans. No hay integración de publicación conectada.</small></div> : null}
            <label className={o.commentField}>Nota o comentario<textarea className={s.input} rows={2} value={comment} maxLength={1500} onChange={(event) => setComment(event.target.value)} placeholder={actions.some((action) => action.id === "request-changes") ? "Qué hay que ajustar y por qué" : "Notas para la próxima etapa"} /></label>
            <div className={o.actions}>
              {actions.map((action) => <button key={action.id} type="button" className={buttonClass(action.id === "request-changes" ? "secondary" : "primary", true)} disabled={busy || (action.id === "request-changes" && !comment.trim())} title={action.id === "request-changes" && !comment.trim() ? "Escribí qué hay que ajustar" : undefined} onClick={() => run(action.id)}>{busy && actionNeedsAudit(action.id, isDesignReview(record)) ? "Revisando…" : action.label}</button>)}
              <span className={o.toneGroup}><select className={s.input} aria-label="Visibilidad del comentario" value={visibility} onChange={(event) => setVisibility(event.target.value as "internal" | "client")} disabled={role === "client"}><option value="internal">Interno</option><option value="client">Compartido con el cliente</option></select><button type="button" className={buttonClass("ghost", true)} disabled={!comment.trim()} onClick={() => { if (operations.comment(record, { text: comment, visibility: role === "client" ? "client" : visibility, role: role === "client" ? "client" : undefined })) setComment(""); }}>Comentar</button></span>
            </div>
            {!actions.length ? <small className={o.muted}>Esta etapa la ejecuta {STAGE_ROLE_LABEL[stage.role].toLowerCase()} ({person}). Podés dejar un comentario.</small> : null}
          </div> : null}
        </div>
      </li>;
    })}</ol>
    {!editable ? <p className={o.muted}>Vista de consulta: tu rol no modifica este contenido.</p> : null}
    <p className={o.muted}>Responsables según <Link className={s.link} href={`/v2/clientes/${client.slug}/contenido?area=lineamientos&tab=operacion`}>Lineamientos › Operación</Link>.</p>
  </section>;
}
