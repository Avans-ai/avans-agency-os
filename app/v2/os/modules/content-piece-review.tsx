"use client";

/* Revisión inteligente del contenido: reglas de los Lineamientos del cliente (siempre) y, si el
 * servidor tiene IA configurada, observaciones del modelo. Cada observación explica el elemento,
 * la regla, por qué es un problema y qué cambiar. Los críticos bloquean el envío hasta corregir o
 * registrar una excepción autorizada. Nada se aprueba solo: siempre decide una persona. */
import { useState } from "react";
import { useOsStore } from "../os-store";
import { previewActor } from "../preview-roles";
import { buttonClass } from "../ui";
import s from "../os.module.css";
import { auditExceptions, auditGate, auditResolutions, auditRuns, canRegisterException, CATEGORY_LABEL, SEVERITY_LABEL, type AuditFinding, type AuditRun, type AuditSeverity } from "./content-audit";
import { LEARNING_LABEL, type LearningKind } from "./content-guidelines-model";
import { formatDateTime } from "./module-ui";
import type { ModuleRecord } from "./types";
import type { ContentGuidelinesApi } from "./use-content-guidelines";
import o from "./content-ops.module.css";

const ORDER: AuditSeverity[] = ["critical", "warning", "info"];
const AI_STATUS: Record<AuditRun["ai"]["status"], string> = { ok: "Reglas + IA", error: "Solo reglas · la IA falló", "no-configurada": "Solo reglas · IA no configurada en el servidor", "no-solicitada": "Solo reglas" };

export function ContentReview({ record, editable, running, aiReady, aiReason, guidelines, onRun, onResolveWithAi, onResolution, onException }: {
  record: ModuleRecord; editable: boolean; running: boolean; aiReady: boolean; aiReason?: string; guidelines: ContentGuidelinesApi;
  onRun: () => void; onResolveWithAi: (finding: AuditFinding) => void;
  onResolution: (input: { auditId: string; finding: AuditFinding; how: "ia" | "manual"; note: string; learning: LearningKind }) => void;
  onException: (auditId: string, justification: string) => unknown;
}) {
  const { role } = useOsStore();
  const runs = auditRuns(record.values);
  const run = runs.at(-1);
  const gate = auditGate(record.values,guidelines.reviewRevision);
  const exceptions = auditExceptions(record.values);
  const resolutions = auditResolutions(record.values);
  const [resolving, setResolving] = useState<string | null>(null);
  const [how, setHow] = useState<"ia" | "manual">("manual");
  const [kind, setKind] = useState<LearningKind>("puntual");
  const [note, setNote] = useState("");
  const [justification, setJustification] = useState("");
  const canException = editable && canRegisterException(role);
  const gateText = gate.status==="missing"?"La revisión se ejecuta automáticamente al enviar. También podés anticiparla.": gate.status === "ok" ? gate.exception ? `Habilitado por excepción de ${gate.exception.actor} (${formatDateTime(gate.exception.at)}).` : gate.warnings.length ? `Sin incumplimientos críticos · ${gate.warnings.length} advertencia(s) para revisar.` : "Sin incumplimientos críticos." : gate.message;

  return <section className={o.card} aria-labelledby={`review-${record.id}`} id={`review-${record.id}`}>
    <header className={o.cardHead}>
      <div><h3 id={`review-${record.id}`}>Revisión inteligente</h3><p className={o.muted}>Al enviar a revisión interna se controlan el copy de cada canal y los textos del boceto con las pautas del plan.</p></div>
      {editable ? <button type="button" className={buttonClass(run ? "secondary" : "primary", true)} onClick={onRun} disabled={running}>{running ? "Revisando…" : run ? "Volver a revisar" : "Revisar contenido"}</button> : null}
    </header>
    <p className={o.gate} data-status={gate.status} role="status">{gateText}</p>
    {run ? <>
      <div className={o.runMeta}><span>{formatDateTime(run.at)} · {run.actor} · {run.contentVersion}</span><span>{AI_STATUS[run.ai.status]}{run.ai.status === "ok" ? ` (${run.ai.provider} · ${run.ai.model})` : run.ai.message ? ` · ${run.ai.message}` : ""}</span><span>Registro: {run.loggedOnServer ? "en la pieza y en el servidor" : "en la pieza"}</span></div>
      <div className={o.counts}>{ORDER.map((severity) => <span key={severity} data-severity={severity}><strong>{run.counts[severity]}</strong>{SEVERITY_LABEL[severity]}</span>)}<span data-severity="ok"><strong>{run.compliances.length}</strong>Cumplimientos</span></div>
      {ORDER.map((severity) => { const list = run.findings.filter((item) => item.severity === severity); return list.length ? <div key={severity} className={o.findingGroup}><h4 data-severity={severity}>{SEVERITY_LABEL[severity]} · {list.length}</h4><ul>{list.map((finding) => {
        const done = resolutions.filter((item) => item.auditId === run.id && item.findingId === finding.id);
        return <li key={finding.id} className={o.finding} data-severity={finding.severity}>
          <div className={o.findingHead}><strong>{finding.element}</strong><span className={o.tag}>{CATEGORY_LABEL[finding.category]}</span><span className={o.tag}>{finding.engine === "ia" ? "IA" : "Regla"}</span></div>
          <dl className={o.findingBody}><div><dt>Regla</dt><dd>{finding.rule} <small>· {finding.ruleSource}</small></dd></div><div><dt>Por qué</dt><dd>{finding.reason}</dd></div><div><dt>Cambio recomendado</dt><dd>{finding.recommendation}</dd></div></dl>
          {done.map((item) => <p key={item.id} className={o.resolved}>Resuelta {item.how === "ia" ? "con IA" : "a mano"} · {LEARNING_LABEL[item.learning]} · {item.actor} · {formatDateTime(item.at)}{item.note ? ` · ${item.note}` : ""}</p>)}
          {editable && !done.length ? resolving === finding.id ? <form className={o.resolveForm} onSubmit={(event) => { event.preventDefault(); onResolution({ auditId: run.id, finding, how, note, learning: kind }); setResolving(null); setNote(""); }}>
            <label>Cómo se resolvió<select className={s.input} value={how} onChange={(event) => setHow(event.target.value as "ia" | "manual")}><option value="manual">A mano</option><option value="ia">Con una propuesta de IA</option></select></label>
            <label>Clasificación<select className={s.input} value={kind} onChange={(event) => setKind(event.target.value as LearningKind)}>{(Object.keys(LEARNING_LABEL) as LearningKind[]).map((item) => <option key={item} value={item}>{LEARNING_LABEL[item]}</option>)}</select></label>
            <label data-wide="true">Nota{kind !== "puntual" ? " (queda para revisión de un PM)" : ""}<input className={s.input} value={note} maxLength={400} onChange={(event) => setNote(event.target.value)} placeholder={finding.recommendation} /></label>
            <div className={o.actions} data-wide="true"><button type="submit" className={buttonClass("primary", true)}>Registrar resolución</button><button type="button" className={buttonClass("ghost", true)} onClick={() => setResolving(null)}>Cancelar</button></div>
          </form> : <div className={o.actions}><button type="button" className={buttonClass("secondary", true)} disabled={!aiReady} title={aiReady ? undefined : aiReason} onClick={() => onResolveWithAi(finding)}>Resolver con IA</button><button type="button" className={buttonClass("ghost", true)} onClick={() => { setResolving(finding.id); setHow("manual"); setKind("puntual"); }}>Registrar resolución</button></div> : null}
        </li>;
      })}</ul></div> : null; })}
      {run.compliances.length ? <details className={o.more}><summary>Cumplimientos · {run.compliances.length}</summary><ul className={o.plainList}>{run.compliances.map((item) => <li key={item}>{item}</li>)}</ul></details> : null}
      {gate.status === "blocked" ? canException ? <form className={o.exception} onSubmit={(event) => { event.preventDefault(); if (onException(run.id, justification)) setJustification(""); }}>
        <label>Excepción autorizada (PM o administrador)<textarea className={s.input} rows={2} value={justification} maxLength={600} onChange={(event) => setJustification(event.target.value)} placeholder="Por qué se envía igual: quién lo pidió, qué riesgo se acepta…" /></label>
        <button type="submit" className={buttonClass("secondary", true)} disabled={justification.trim().length < 15}>Registrar excepción</button>
      </form> : <p className={o.muted}>Corregí el contenido y volvé a revisar, o pedí a un PM que registre una excepción.</p> : null}
    </> : <p className={o.empty}>Todavía no se revisó este contenido.</p>}
    {runs.length > 1 || exceptions.length ? <details className={o.more}><summary>Historial de revisiones · {runs.length}</summary><ol className={o.plainList}>{[...runs].reverse().map((item) => <li key={item.id}>{formatDateTime(item.at)} · {item.actor} · {item.contentVersion} · {item.counts.critical} crít. / {item.counts.warning} adv. / {item.counts.info} inf. · {item.engines.join(" + ")}{exceptions.filter((entry) => entry.auditId === item.id).map((entry) => <small key={entry.id}> · Excepción de {entry.actor}: «{entry.justification}»</small>)}</li>)}</ol></details> : null}
    <p className={o.muted}>La revisión no aprueba ni cambia el contenido: la decisión es del equipo. Actor: {previewActor(role)}.</p>
  </section>;
}
