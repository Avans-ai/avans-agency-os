"use client";
import {agencyRole} from "../shared-cache";

/* Editor por canal. Una única fecha por pieza y validaciones por etapa. */
import { CalendarDays, ChevronDown, Info, PanelsTopLeft, Sparkles, X } from "lucide-react";
import { examplePieceUrl,practiceSlug,exampleSlug } from "./content-example";
import { ContentMedia } from "./content-media";
import { ChannelLogo } from "./channel-logo";
import e from "./content-composer.module.css";
import Link from "next/link";
import { useRef, useState } from "react";
import type { OsClient } from "../os-data";
import { sharedOpen,axisExample } from "../shared-cache";
import { useOsStore } from "../os-store";
import { previewActor } from "../preview-roles";
import { useUnsavedChanges } from "../navigation/back";
import { buttonClass } from "../ui";
import s from "../os.module.css";
import { actionNeedsAudit, auditGate, withAuditRun, type AuditFinding } from "./content-audit";
import { CHANNEL_COPY_LIMIT, CONTENT_CHANNELS, compatibleFormats, publicationDraft, publicationFields, type PublicationDraft } from "./content-channels";
import {ProductionPanel} from "./production-panel";
import {allowed,productionLabel} from "./production";
import { HistoryTab, PreproductionTab, workflowRole } from "./content-detail";
import { MaterialLinks } from "./content-materials";
import { ContentPieceForm } from "./content-piece-form";
import { ContentReview } from "./content-piece-review";
import type {Wireframe} from "./content-wireframe";
import { WireframeEditor } from "./content-piece-wireframe";
import { AxisTag, ScheduleTag, StagePill, useContentThumbs } from "./content-ui";
import { canUploadOriginal, CONTENT_STAGES, STAGE_ROLE_LABEL, contentComments, contentState, contentTransitions, contentVersionLabel, currentDesignVersion, getContentActions, isDesignReview, preproductionChecklist, safeContentUrl, stageIdForState, stageIndex, stageOwnersOf, type ContentAction, type ContentState } from "./content-workflow";
import { formatDateTime } from "./module-ui";
import { useModuleRecords } from "./store";
import type { ModuleRecord } from "./types";
import { useContentAi, type AiMeta, type AiProposal } from "./use-content-ai";
import {editorialAxes} from "./editorial-plan";
import { useContentGuidelinesDoc } from "./use-content-guidelines";
import { aiRuns, useContentOperations, type AiRunEntry } from "./use-content-operations";
import { Check as StageCheck, ChevronDown as StageChevron, TriangleAlert as StageAlert } from "lucide-react";
import validationStyles from "./content-validation.module.css";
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
  const { role:base, notify } = useOsStore();
  const role=record.values.calendario?agencyRole(base):base;
  const { data } = useModuleRecords(client.slug, "contenidos", ["piezas", "ejes"]);
  const { data: designData } = useModuleRecords(client.slug, "diseno-marca", ["trabajos"]);
  const thumbs = useContentThumbs(client);
  const guidelines = useContentGuidelinesDoc(client);
  const operations = useContentOperations(client,guidelines.plan);
  const pieces = (data.piezas || []).filter((item) => item.client === client.slug);
  const axes = editorialAxes(guidelines.plan,client.slug,data.ejes||[]);
  const ai = useContentAi(client, guidelines, { pieces, axes });
  const v = record.values;
  const state = contentState(record);
  const designReturn = state === "Ajustes" && isDesignReview(record);
  const monthly=!!v.calendario;
  const contentRole = monthly?allowed(role,"content"):CONTENT_ROLES.includes(role);
  const canEdit = editable && contentRole && (state === "Borrador" || (state === "Ajustes" && !designReturn));
  const canWireframe = editable && contentRole && (!monthly||state!=="Preproducción") && (["Borrador", "Preproducción"].includes(state) || (state === "Ajustes" && !designReturn));
  const designRequest = (designData.trabajos || []).find((item) => item.values.contenidoId === record.id);
  const readiness = preproductionChecklist(v);

  const saved = publicationDraft(v);
  const [pending, setPending] = useState<{ base: string; value: PublicationDraft } | null>(null);
  const [tab, setTab] = useState("");
  const scheduling = editable && contentRole && getContentActions(record, workflowRole(role)).some(({ id }) => id === "schedule");
  const draft = pending && (canEdit || scheduling) ? pending.value : saved;
  const { channels, formats, copies, date, time } = draft;
  const active = channels.includes(tab) ? tab : channels[0] || "";
  const copy = copies[active] ?? v.copy ?? "";
  const savedKey = JSON.stringify(saved);
  const dirty = JSON.stringify(publicationFields(draft)) !== JSON.stringify(publicationFields(saved));
  const copyDirty = canEdit && dirty;
  const conflicts = dirty && pending?.base !== savedKey;
  const [sketchDirty,setSketchDirty]=useState(false);
  const [sketch,setSketch]=useState<Wireframe|null>(null);
  const wirePanel = useRef<HTMLDetailsElement>(null);
  const issues = useRef<HTMLDivElement>(null);
  const aiPanel = useRef<HTMLDetailsElement>(null);
  const available = Array.from(new Set([...CONTENT_CHANNELS, ...channels]));
  const canUpload = editable && (contentRole||role==="designer") && canUploadOriginal(record, workflowRole(role));
  const gate = auditGate(v,guidelines.reviewRevision);
  const [seenReview,setSeenReview]=useState("");
  const reviewing=useRef(false);
  function update(fields: Partial<PublicationDraft>) {
    setPending((prev) => ({ base: prev?.base ?? savedKey, value: { ...(prev?.value ?? saved), ...fields } }));
  }
  function chooseChannel(name: string) {
    if (!channels.includes(name)) {
      if (!canEdit) return;
      const options = compatibleFormats(name);
      const format = formats[name] || (options.includes(formats[active]) ? formats[active] : options[0]);
      update({ channels: [...channels, name], formats: { ...formats, [name]: format }, copies: { ...copies, [name]: copies[name] ?? copy } });
    }
    setTab(name);
  }
  function removeChannel() {
    if (!canEdit || channels.length < 2) return;
    const remaining = channels.filter((channel) => channel !== active);
    update({ channels: remaining });
    setTab(remaining[0]);
    setPendingAi(undefined);
  }
  function setCopy(text: string) {
    update({ copies: { ...copies, [active]: text } });
  }
  function discard() {
    setPending(null);
    setPendingAi(undefined);
    setTab("");
  }
  function showPanel(panel: HTMLDetailsElement | null) {
    if (!panel) return;
    panel.open = true;
    panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  const [pendingAi, setPendingAi] = useState<AiRunEntry | undefined>();
  const [proposals, setProposals] = useState<{ action: string; list: AiProposal[]; notes: string[]; entry: AiRunEntry; finding?: string } | null>(null);
  const [aiBusy, setAiBusy] = useState("");
  const [aiError, setAiError] = useState("");
  const [tone, setTone] = useState(TONES[0]);
  const [auditing, setAuditing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [preDirty, setPreDirty] = useState(false);
  useUnsavedChanges(`content-copy:${record.id}`, dirty || preDirty);
  const actor = previewActor(role);
  const limit = CHANNEL_COPY_LIMIT[active];
  const thumb = thumbs(record.id);
  const aiReady = Boolean(ai.status?.configured);

  async function askAi(action: "copy" | "improve" | "variants" | "tone", options: Parameters<typeof ai.propose>[2] = {}, finding?: string) {
    showPanel(aiPanel.current);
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
    document.getElementById(`copy-${record.id}`)?.scrollIntoView({block:"center"});
    notify("Propuesta cargada en el editor. Revisala y guardala si estás de acuerdo.");
  }
  function discardProposals() {
    if (proposals) operations.logAiRun(record, { ...proposals.entry, applied: false, note: "Propuestas descartadas" });
    setProposals(null);
  }
  function saveCopy() {
    if (!conflicts && operations.savePublication(record, draft, pendingAi)) {
      setPending(null);
      setPendingAi(undefined);
    }
  }
  async function act(action: ContentAction, extra: { comment: string; patch: Record<string, string> }) {
    if(sketchDirty){showPanel(wirePanel.current);notify("Guardá o descartá el boceto antes de avanzar.","error");return false;}
    if(reviewing.current)return false;
    const toManager=action==="submit"||(action==="resubmit"&&!designReturn);
    if (conflicts || (copyDirty&&!toManager) || aiBusy || proposals) { notify("Guardá o descartá los cambios antes de avanzar.", "error"); return false; }
    let target=record;
    if(copyDirty){
      const next=operations.savePublication(record,draft,pendingAi);
      if(!next)return false;
      target=next;setPending(null);setPendingAi(undefined);
    }
    let audit;
    if (actionNeedsAudit(action, isDesignReview(target))) {
      const current=auditGate(target.values,guidelines.reviewRevision);
      const acknowledged=current.status==="ok" && (current.run.id===seenReview || (!!current.exception && current.run.ai.status!=="no-solicitada"));
      // La confirmación de advertencias reutiliza exclusivamente esa versión.
      if(current.status!=="ok" || (toManager&&!acknowledged)){
        reviewing.current=true;
        setAuditing(true);
        try { audit = await ai.audit(target, actor); } finally { reviewing.current=false;setAuditing(false); }
        const result=auditGate(withAuditRun(target.values,audit),guidelines.reviewRevision);
        if(result.status!=="ok" || (toManager && audit.findings.length>0)){
          const savedReview=operations.recordAudit(target,audit);
          if(!savedReview)return false;
          if(result.status==="ok"){
            setSeenReview(audit.id);
            notify("Leé las sugerencias. Podés corregir la pieza o confirmar el envío.");
          }else notify(result.message,"error");
          requestAnimationFrame(()=>issues.current?.scrollIntoView({behavior:"smooth",block:"nearest"}));
          return false;
        }
      }
    }
    const done=operations.transition(target,action,{comment:extra.comment,patch:extra.patch,audit,owners:guidelines.ownerValues()});
    if (done){setPending(null);setSeenReview("");}
    return done;
  }

  const feedback = !dirty && !sketchDirty && (canEdit || state==="Revisión interna de producción") &&
    (gate.status==="blocked" || (gate.status==="stale" && gate.run.ai.status==="error") ||
      (gate.status==="ok" && canEdit && (gate.run.id===seenReview || gate.exception)));
  const writingTools=!axisExample(record.client)&&canEdit&&(aiReady||!sharedOpen());
  return <div className={o.view}>
    <header className={o.viewHead}>
      <button type="button" className={buttonClass("ghost", true)} onClick={onClose}>← Volver a planificación</button>
      <div className={o.viewTitle}>
        <h2>{v.titulo || "Contenido sin título"}</h2>
        <div className={o.chipRow}>{monthly?<strong>{productionLabel(state)}</strong>:<StagePill state={state} />}<ScheduleTag record={record} /><span className={o.muted}>{contentVersionLabel(record)}</span>{record.source === "demo" ? <span className={o.tag}>Ejemplo</span> : null}<span className={o.code} title="Código interno">{record.id}</span></div>
      </div>
      {canEdit ? <button type="button" className={buttonClass("secondary", true)} disabled={copyDirty||sketchDirty||auditing||Boolean(aiBusy||proposals)} title={copyDirty ? "Guardá o descartá los cambios de la publicación primero" : undefined} onClick={() => setEditing(true)}>Editar datos</button> : null}
    </header>

    <div className={o.detailGrid}>
      <div className={o.mainCol}>
        {(v.ideaPlanSource==="claude"||v.borradorIA)&&role!=="client"&&role!=="provider"&&<details className={o.card} aria-label="Guía del borrador" open={role==="pm"||role==="designer"}>
          <summary className={o.summary}>{role==="designer"?"Indicaciones para Diseño":role==="pm"?"Antes de presentar al cliente":"Guía del borrador"}</summary>
          {role!=="designer"&&v.idea&&<p>{v.idea}</p>}
          {role!=="pm"&&v.brief&&<p><strong>Diseño · </strong>{v.brief}</p>}
          {role!=="designer"&&v.controlPM&&<p><strong>Para validar · </strong>{v.controlPM}</p>}
        </details>}
        <section className={`${o.card} ${e.composer}`} aria-label="Vista previa">
          {v.borradorIA&&canEdit&&<div className={o.draftLabel}><Sparkles size={16} aria-hidden/>Borrador de Claude<span>Revisá el copy y el boceto de cada canal.</span></div>}
          <div className={e.layout}>
            <ContentMedia sketch={sketch} client={client} record={record} channel={active} format={formats[active] || ""} copy={copy}
              thumb={active === v.canal && formats[active] === saved.formats[active] ? thumb : null}
              canUpload={canUpload && !auditing && saved.channels.includes(active) && saved.formats[active] === formats[active]}
              onEditWireframe={canWireframe ? (index) => {
                showPanel(wirePanel.current);
                const tile=wirePanel.current?.querySelectorAll("ol > li")[index];
                const field=tile?.querySelector("textarea");
                if(field){field.focus({preventScroll:true});tile?.scrollIntoView({block:"center"});}
              } : undefined} />
            <div className={e.editor}>
              <header className={e.head}><h3>Canales y formatos</h3><span>{channels.length} de {available.length}</span></header>
              <div className={e.rail} role="group" aria-label="Canales de publicación">
                {available.map((name) => {
                  const on = channels.includes(name);
                  const title = on ? `${name} · ${formats[name] || "Sin formato"}` : canEdit ? `Agregar ${name}` : `${name} · sin seleccionar`;
                  return <button type="button" key={name} aria-label={title} title={title}
                    aria-pressed={on} data-current={active === name || undefined}
                    disabled={(!canEdit && !on) || sketchDirty || auditing || Boolean(aiBusy || proposals)}
                    onClick={() => chooseChannel(name)}>
                    <ChannelLogo channel={name} size={21} decorative />
                  </button>;
                })}
              </div>
              <div className={e.channel}>
                <strong>{active || "Elegí un canal"}</strong>
                {canEdit && compatibleFormats(active).length ? <select className={s.input} disabled={sketchDirty||auditing||Boolean(aiBusy||proposals)} aria-label={`Formato de ${active}`} value={formats[active] || ""}
                  onChange={(event) => update({ formats: { ...formats, [active]: event.target.value } })}>
                  {!formats[active] ? <option value="">Elegí un formato</option> : null}
                  {compatibleFormats(active).map((format) => <option key={format}>{format}</option>)}
                </select> : <span>{formats[active]}</span>}
                {canEdit && channels.length > 1 ? <button type="button" aria-label={`Quitar ${active}`} title="Quitar de esta publicación" onClick={removeChannel} disabled={sketchDirty||auditing||Boolean(aiBusy || proposals)}><X size={16} /></button> : null}
              </div>
              <div className={e.copyBox}>
                <div className={e.copyHead}>
                  <strong id={`copy-${record.id}`}>Copy{active ? ` · ${active}` : ""}</strong>
                  {canEdit && channels.length > 1 ? <button type="button" disabled={auditing||Boolean(aiBusy||proposals)||channels.every((name) => copies[name] === copy)}
                    onClick={() => update({ copies: Object.fromEntries(channels.map((name) => [name, copy])) })}>Usar en todas</button> : null}
                </div>
                {canEdit ? <textarea aria-label="Copy del contenido" rows={6} maxLength={5000} value={copy} disabled={auditing || !active || Boolean(aiBusy || proposals)}
                  placeholder={`Escribí el texto para ${active || "la publicación"}…`}
                  onChange={(event) => setCopy(event.target.value)} /> : <p>{copy || "Sin copy."}</p>}
                <div className={e.counter} data-over={limit && copy.length > limit ? "true" : undefined}>
                  {writingTools ? <button type="button" onClick={() => showPanel(aiPanel.current)}><Sparkles size={14} /> Mejorar con IA</button> : <span>{canEdit?(v.borradorIA?"Borrador editable":""):"Solo lectura"}</span>}
                  <span>{copy.length} {limit ? `/ ${limit.toLocaleString("es-AR")}` : "caracteres"}</span>
                </div>
              </div>
              {pendingAi ? <small>Propuesta de IA pendiente de guardar.</small> : null}
              {canUpload && (!saved.channels.includes(active) || saved.formats[active] !== formats[active]) ? <small>Guardá el canal y el formato para subir originales.</small> : null}
              <div className={e.plan}>
                <strong><CalendarDays size={16} />{state === "Programado" ? "Programación local" : scheduling ? "Confirmá la programación en Validación" : "Fecha prevista"}</strong>
                {channels.length > 1 ? <small>Para todos los canales</small> : null}
              </div>
              {canEdit || scheduling&&!monthly ? <div className={e.dates}>
                <input aria-label="Fecha de la publicación" className={s.input} type="date" value={date} onChange={(event) => update({ date: event.target.value })} />
                <input aria-label="Hora de la publicación" className={s.input} type="time" value={time} onChange={(event) => update({ time: event.target.value })} />
              </div> : <p className={e.readDate}>{date ? date.split("-").reverse().join("/") : "Sin fecha"}{time ? ` · ${time}` : ""}</p>}
              {conflicts ? <small role="alert" className={s.fieldError}>La publicación cambió en otra vista. Copiá tus cambios y descartá el borrador antes de editar la versión nueva.</small> : null}
              {canEdit || scheduling&&!monthly ? <div className={e.save}>
                {dirty ? <button type="button" className={buttonClass("ghost", true)} onClick={discard}>Descartar</button> : null}
                {canEdit ? <button type="button" className={buttonClass("primary", true)} disabled={!copyDirty || conflicts || auditing || Boolean(aiBusy || proposals)} onClick={saveCopy}>Guardar cambios</button>
                  : <button type="button" className={buttonClass("primary", true)} disabled={!date || !time || conflicts || auditing}
                      onClick={() => void act("schedule", { comment: "", patch: { fecha: date, hora: time } })}>Registrar programación</button>}
              </div> : null}
              {scheduling ? <small>Registro local en Avans. No publica en redes.</small> : null}
              {!canEdit && !scheduling ? <small>{contentRole ? "El copy se edita en Redacción o Ajustes de la propuesta." : "Tu rol no edita el copy."}</small> : null}
            </div>
          </div>
          <div className={e.utilities}>
            {feedback&&<div ref={issues} className={o.issues}>
              <ContentReview record={record} editable={editable && (contentRole||monthly&&role==="pm")} aiReady={aiReady && canEdit} guidelines={guidelines}
          onResolveWithAi={(finding: AuditFinding) => { if (!canEdit) { notify("El copy se corrige en Redacción o Ajustes.", "error"); return; } void askAi("improve", { findings: [{ element: finding.element, rule: finding.rule, reason: finding.reason, recommendation: finding.recommendation }] }, finding.id); document.getElementById(`copy-${record.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
          onResolution={({ auditId, finding, how, note, learning }) => {
            if (!operations.recordResolution(record, { auditId, findingId: finding.id, how, note, learning })) return;
            if (learning !== "puntual") guidelines.addLearning({ kind: learning, text: note.trim() || finding.recommendation, rule: finding.rule, field: finding.field, contentId: record.id, contentTitle: v.titulo, auditId, findingId: finding.id });
            notify(learning === "puntual" ? "Resolución registrada" : "Resolución registrada · el aprendizaje queda pendiente de revisión en Lineamientos", "success");
          }}
          onException={(auditId, justification) => operations.registerException(record, auditId, justification)} />
            </div>}
            <details ref={wirePanel} data-tool="wireframe" open={record.client===practiceSlug||undefined}>
              <summary><PanelsTopLeft size={16} /> Estructura del boceto<ChevronDown size={15} /></summary>
              <WireframeEditor key={record.id} onPreview={setSketch} onChannel={setTab} copyDirty={copyDirty} record={record} channels={saved.channels} formats={saved.formats} preferred={active} onDirty={setSketchDirty} editable={canWireframe && !auditing} guidelines={guidelines} ai={ai} onSave={(wireframe, entry) => {
                if (copyDirty) { notify("Guardá primero los cambios de la publicación.", "error"); return null; }
                return operations.saveWireframe(record, wireframe, entry);
              }} onLog={(entry) => operations.logAiRun(record, entry)} />
            </details>
            {writingTools ? <details ref={aiPanel} data-tool="ai">
              <summary><Sparkles size={16} /> Asistente de redacción<ChevronDown size={15} /></summary>
              <div className={o.aiBox} aria-label="Mejorar con IA">
            <div className={o.aiHead}><strong>Mejorar con IA</strong><small className={o.muted}>{ai.status === null ? "Consultando el servicio…" : aiReady ? `${ai.status.provider} · ${ai.status.model} · contexto solo de ${client.name}` : `No disponible: ${ai.status.reason}`}</small></div>
            {canEdit ? <div className={o.actions}>
              <button type="button" className={buttonClass("secondary", true)} disabled={!aiReady || Boolean(aiBusy)} onClick={() => askAi("copy")}>{aiBusy === "copy" ? "Generando…" : "Primer borrador"}</button>
              <button type="button" className={buttonClass("secondary", true)} disabled={!aiReady || Boolean(aiBusy) || !(copy || v.idea)} onClick={() => askAi("improve")}>{aiBusy === "improve" ? "Mejorando…" : "Mejorar"}</button>
              <button type="button" className={buttonClass("secondary", true)} disabled={!aiReady || Boolean(aiBusy) || !(copy || v.idea)} onClick={() => askAi("variants")}>{aiBusy === "variants" ? "Generando…" : "Alternativas y titulares"}</button>
              <span className={o.toneGroup}><select className={s.input} aria-label="Tono" value={tone} onChange={(event) => setTone(event.target.value)}>{TONES.map((item) => <option key={item}>{item}</option>)}</select><button type="button" className={buttonClass("secondary", true)} disabled={!aiReady || Boolean(aiBusy) || !(copy || v.idea)} onClick={() => askAi("tone", { tone })}>{aiBusy === "tone" ? "Ajustando…" : "Ajustar tono"}</button></span>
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
            </details> : null}
            <details>
              <summary><Info size={16} /> Datos de la propuesta<ChevronDown size={15} /></summary>
              <dl className={o.facts}>
                <div><dt>Eje temático</dt><dd><AxisTag axes={axes} id={v.eje} /></dd></div>
                <div><dt>Idea o concepto</dt><dd>{v.idea || "Sin completar"}</dd></div>
                {v.copyOrigen ? <div><dt>Origen del copy</dt><dd>{v.copyOrigen}</dd></div> : null}
                {safeContentUrl(v.referencia) ? <div><dt>Referencia</dt><dd><a className={s.link} href={v.referencia} target="_blank" rel="noreferrer">Abrir referencia</a></dd></div> : null}
              </dl>
            </details>
          </div>
        </section>

        {!monthly&&["Preproducción", "Producción de diseño", "Información del cliente"].includes(state) ? <section className={o.card} aria-label="Coordinación de producción"><header className={o.cardHead}><div><h3>Coordinación de producción</h3><p className={o.muted}>Lo que Diseño necesita para producir la pieza final.</p></div>{state === "Preproducción" ? <span className={o.tag} role="status">{readiness.done}/{readiness.total} listo{readiness.missing.length ? ` · falta: ${readiness.missing.join(", ").toLowerCase()}` : " · listo para diseño"}</span> : null}</header><PreproductionTab key={record.updatedAt} client={client} record={record} editable={editable && contentRole && state !== "Información del cliente"} designRequest={designRequest} onDirty={setPreDirty} /></section> : null}

        {/* Referencias del repositorio de Archivos y documentos: se vinculan, no se piden ni se copian. */}
        <div className={o.card}><MaterialLinks client={client} record={record} canLink={!axisExample(record.client) && editable && contentRole&&(!monthly||canEdit||state==="Preproducción")} /></div>

        <details className={o.card}><summary className={o.summary}>Historial completo y uso de IA</summary>
          <HistoryTab record={record} />
          {aiRuns(v).length ? <><h4>Ejecuciones de IA · {aiRuns(v).length}</h4><ol className={o.plainList}>{[...aiRuns(v)].reverse().map((entry) => <li key={`${entry.id}-${entry.at}`}>{formatDateTime(entry.at)} · {entry.actor} · {entry.action} · {entry.provider || "—"} {entry.model} · {entry.status === "ok" ? entry.applied ? "aplicada tras revisión" : entry.applied === false ? "descartada" : "generada" : "error"}{entry.inputTokens ? ` · ${entry.inputTokens}/${entry.outputTokens} tokens` : ""}{entry.note ? ` · ${entry.note}` : ""}</li>)}</ol></> : null}
        </details>
      </div>

      <aside className={o.sideCol} aria-label="Validación">
        {canEdit&&(auditing||sketchDirty||gate.status==="ok"&&gate.run.id===seenReview&&feedback)&&<p className={o.muted} role="status">{auditing?"Comprobando la entrega…":sketchDirty?"Guardá los cambios del boceto para enviar.":"Revisá las sugerencias y confirmá el envío al gestor."}</p>}
        {monthly?<ProductionPanel key={state+"-"+record.id} record={record} ops={operations} role={workflowRole(role)} editable={editable} busy={auditing||sketchDirty||!!aiBusy||!!proposals} confirming={gate.status==="ok"&&gate.run.id===seenReview&&!copyDirty&&!sketchDirty}
          date={date} time={time} setDate={date=>update({date})} setTime={time=>update({time})} onAct={act}/>:<ValidationTimeline confirming={gate.status==="ok"&&gate.run.id===seenReview&&!copyDirty&&!sketchDirty} date={date} time={time} setDate={(date) => update({date})} setTime={(time) => update({time})} client={client} record={record} editable={editable} guidelines={guidelines.assignments} busy={auditing} onAct={act} designRequest={designRequest} />}
      </aside>
    </div>
    {editing ? <ContentPieceForm editing client={client} title="Editar contenido" submitLabel="Guardar cambios" initial={v} axes={axes} onClose={() => setEditing(false)} onSave={(values) => { if (operations.saveDraft(values, record)) { setEditing(false); notify("Contenido actualizado", "success"); } }} /> : null}
  </div>;
}

type Assignments = ReturnType<typeof useContentGuidelinesDoc>["assignments"];
function ValidationTimeline({ confirming,client, record, editable, guidelines, busy, onAct, designRequest, date, time, setDate, setTime }: { confirming:boolean;date: string; time: string; setDate: (value: string) => void; setTime: (value: string) => void; client: OsClient; record: ModuleRecord; editable: boolean; guidelines: Assignments; busy: boolean; onAct: (action: ContentAction, extra: { comment: string; patch: Record<string, string> }) => Promise<unknown> | unknown; designRequest?: ModuleRecord }) {
  const { role } = useOsStore();
  const operations = useContentOperations(client);
  const state = contentState(record);
  const currentStage = stageIdForState(state, record.values.returnState);
  const currentIndex = stageIndex(currentStage);
  const owners = stageOwnersOf(record.values);
  const transitions = contentTransitions(record);
  const comments = contentComments(record).filter((entry) => !transitions.some((item) => item.at === entry.at && item.actor === entry.actor));
  const trial = axisExample(record.client);
  const stages=CONTENT_STAGES;
  const practice=trial&&record.client===practiceSlug;
  const needsAxis=trial&&!practice&&!record.values.eje;
  const delivered = trial && state==="Revisión interna de producción";
  const actions = editable && !delivered && !practice && !needsAxis ? getContentActions(record, workflowRole(role)).filter(a=>!trial||a.id==="submit") : [];
  const [comment, setComment] = useState("");
  const [visibility, setVisibility] = useState<"internal" | "client">("internal");
  const [designUrl, setDesignUrl] = useState(record.values.archivoDiseno || "");
  const [version, setVersion] = useState(record.values.version || "v1");
  const designAction = actions.some((action) => action.id === "deliver-design") || (state === "Ajustes" && isDesignReview(record) && actions.length > 0);
  const scheduling = actions.some((action) => action.id === "schedule");
  useUnsavedChanges(`content-timeline:${record.id}`, Boolean(comment.trim()));
  const stageOf = (value: string) => stageIdForState(value as ContentState);
  // Un reenvío desde Ajustes pertenece a Diseño si vuelve a la revisión de la pieza.
  const transitionStage = (item: (typeof transitions)[number]) => item.from === "Ajustes" ? (DESIGN_REVIEW_STATES.includes(item.to) ? "diseno" : "redaccion") : stageOf(item.from);
  const finished = state === "Programado" || state === "Publicada";
  const completed = finished ? stages.length : Math.max(0, currentIndex);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  async function run(action: ContentAction) {
    const patch: Record<string, string> = action === "schedule" ? { fecha: date, hora: time } : designAction ? { archivoDiseno: designUrl, version } : {};
    if (await onAct(action, { comment, patch })) setComment("");
  }

  return <section className={o.timelineCard} aria-labelledby={`timeline-${record.id}`}>
    <div className={validationStyles.header}>
      <h3 id={`timeline-${record.id}`}>Validación</h3>
      <span aria-live="polite">{completed} de {stages.length}</span>
      <progress aria-label="Etapas completadas" value={completed} max={stages.length} />
    </div>
    {trial&&<div className={validationStyles.trial}>
      {!editable&&!delivered?"Vista de lectura del ensayo. Podés consultar todas las etapas.":practice?<>Copia editable. Podés guardar cambios sin modificar la pieza del PM.
        <Link className={s.link} href={examplePieceUrl(exampleSlug)}>Ver pieza de prueba</Link></>:
       delivered?<>La versión enviada al PM queda en revisión interna. El cliente no recibe avisos.
         {role==="admin"&&<Link className={s.link} href={examplePieceUrl(practiceSlug)}>Seguir editando en una copia</Link>}</>:
       needsAxis?<>Podés editar el boceto y subir originales. Para enviarlo al PM, elegí un eje aprobado en Editar datos.
         {role==="admin"&&<Link className={s.link} href={"/v2/clientes/"+exampleSlug+"?view=plan#plan-contenidos"}>Ver ejes del plan</Link>}</>:
         "La prueba termina en revisión interna. Las etapas siguientes quedan visibles."}
    </div>}
    <ol className={o.timeline}>{stages.map((stage, index) => {
      const status = index < completed ? "done" : index === currentIndex ? "current" : "pending";
      const statusLabel = status === "done" ? "Completada" : status === "current" ? state : "Pendiente";
      const adjusting = status === "current" && state === "Ajustes";
      const open = Boolean(expanded[stage.id]);
      const panelId = `stage-${record.id}-${stage.id}`;
      const person = owners[stage.id] || guidelines[stage.id]?.owner || "Sin asignar";
      const ownerRole=STAGE_ROLE_LABEL[stage.role];
      const responsible=person===ownerRole||person.startsWith(ownerRole+" · ")?person:ownerRole+(person!=="Sin asignar"?" · "+person:"");
      const validators = guidelines[stage.id]?.validators || [];
      const events = transitions.filter((item) => transitionStage(item) === stage.id);
      const notes = comments.filter((entry) => entry.stage && stageOf(entry.stage) === stage.id);
      const done = events.at(-1);
      return <li key={stage.id} className={validationStyles.row} data-status={status} data-adjusting={adjusting || undefined} aria-current={status === "current" ? "step" : undefined}>
        <button
          type="button" className={validationStyles.toggle}
          data-current-stage={status === "current" || undefined}
          aria-controls={panelId} aria-expanded={open}
          aria-label={`${stage.label} · ${statusLabel}`} title={statusLabel}
          onClick={() => setExpanded((previous) => ({ ...previous, [stage.id]: !previous[stage.id] }))}
        >
          <span className={validationStyles.icon} aria-hidden="true">
            {status === "done" ? <StageCheck size={13} strokeWidth={3} /> : adjusting ? <StageAlert size={18} /> : null}
          </span>
          <span className={validationStyles.step}>
            <span>{stage.label}</span>
            <small>{responsible}</small>
          </span>
          <span className={validationStyles.badge}>{status==="current"&&!adjusting?"En curso":statusLabel}</span>
          <StageChevron className={validationStyles.chevron} size={16} aria-hidden="true" />
        </button>
        {/* Mantener los controles montados conserva los borradores al cerrar la etapa. */}
        <div id={panelId} className={validationStyles.panel} inert={!open}>
          <div className={validationStyles.clip}>
            <div className={o.stageBody}>
              <span className={o.stageState}>{statusLabel}</span>
              <small className={o.muted}>{responsible}{person==="Sin asignar"?" · Sin asignar":""}{validators.length ? ` · valida: ${validators.join(", ")}` : ""}</small>
              {done ? <small className={o.muted}>{formatDateTime(done.at)}</small> : null}
              <p className={o.stageDoes}>{stage.does}</p>
              {events.length || notes.length ? <ul className={o.events}>
                {events.map((item) => <li key={item.id} data-action={item.action}><strong>{item.actor}</strong> {ACTION_TEXT[item.action] || item.action} <small>· {formatDateTime(item.at)}{item.version ? ` · ${item.version}` : ""}</small>{item.comment ? <q>{item.comment}</q> : null}</li>)}
                {notes.map((entry) => <li key={entry.id} data-action="comment"><strong>{entry.actor}</strong> comentó <small>· {formatDateTime(entry.at)} · {entry.visibility === "client" ? "compartido con el cliente" : "interno"}</small><q>{entry.text}</q>{safeContentUrl(entry.attachmentUrl) ? <a className={s.link} href={entry.attachmentUrl} target="_blank" rel="noreferrer">{entry.attachmentName || "Material"}</a> : null}</li>)}
              </ul> : null}
              {status === "current" && editable && !delivered && !practice && !needsAxis ? <div className={o.stageActions}>
                {designAction ? <div className={o.fieldGrid}><label>Enlace a la pieza<input className={s.input} type="url" value={designUrl} onChange={(event) => setDesignUrl(event.target.value)} placeholder="https://…" /></label><label>Versión<input className={s.input} value={version} onChange={(event) => setVersion(event.target.value)} /></label>{state === "Ajustes" ? <small className={o.muted}>Lo aprobado sobre {currentDesignVersion(record)} no vale para una versión nueva.</small> : null}{designRequest ? <Link className={s.link} href={`/v2/clientes/${client.slug}/diseno-marca?seccion=trabajos&registro=${designRequest.id}`}>Abrir el pedido de diseño</Link> : null}</div> : null}
                {scheduling ? <div className={o.fieldGrid}><label>Fecha<input className={s.input} type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label><label>Hora<input className={s.input} type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label><small className={o.muted}>Se registra en Avans. No hay integración de publicación conectada.</small></div> : null}
                <label className={o.commentField}>Nota o comentario<textarea className={s.input} rows={2} value={comment} maxLength={1500} onChange={(event) => setComment(event.target.value)} placeholder={actions.some((action) => action.id === "request-changes") ? "Qué hay que ajustar y por qué" : "Notas para la próxima etapa"} /></label>
                <div className={o.actions}>
                  {actions.map((action) => <button key={action.id} type="button" className={buttonClass(action.id === "request-changes" ? "secondary" : "primary", true)} disabled={busy || (action.id === "request-changes" && !comment.trim())} title={action.id === "request-changes" && !comment.trim() ? "Escribí qué hay que ajustar" : undefined} onClick={() => run(action.id)}>{busy && actionNeedsAudit(action.id, isDesignReview(record)) ? "Revisando…" : confirming && ["submit","resubmit"].includes(action.id)?"Confirmar envío al gestor":action.label}</button>)}
                  {!trial && <span className={o.toneGroup}><select className={s.input} aria-label="Visibilidad del comentario" value={visibility} onChange={(event) => setVisibility(event.target.value as "internal" | "client")} disabled={role === "client"}><option value="internal">Interno</option><option value="client">Compartido con el cliente</option></select><button type="button" className={buttonClass("ghost", true)} disabled={!comment.trim()} onClick={() => { if (operations.comment(record, { text: comment, visibility: role === "client" ? "client" : visibility, role: role === "client" ? "client" : undefined })) setComment(""); }}>Comentar</button></span>}
                </div>
                {!actions.length ? <small className={o.muted}>Esta etapa la ejecuta {STAGE_ROLE_LABEL[stage.role].toLowerCase()} ({person}). Podés dejar un comentario.</small> : null}
              </div> : null}
            </div>
          </div>
        </div>
      </li>;
    })}</ol>
    {!editable ? <p className={o.muted}>Vista de consulta: tu rol no modifica este contenido.</p> : null}
    <p className={o.muted}>Responsables según <Link className={s.link} href={`/v2/clientes/${client.slug}/contenido?area=lineamientos&tab=operacion`}>Lineamientos › Operación</Link>.</p>
  </section>;
}
