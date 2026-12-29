"use client";
import {agencyRole} from "../shared-cache";

/* Revisión inteligente del contenido: reglas de los Lineamientos del cliente (siempre) y, si el
 * servidor tiene IA configurada, observaciones del modelo. Cada observación explica el elemento,
 * la regla, por qué es un problema y qué cambiar. Los críticos bloquean el envío hasta corregir o
 * registrar una excepción autorizada. Nada se aprueba solo: siempre decide una persona. */
import { useState } from "react";
import { sharedOpen } from "../shared-cache";
import { useOsStore } from "../os-store";
import { buttonClass } from "../ui";
import s from "../os.module.css";
import { auditGate, auditResolutions, auditRuns, canRegisterException, CATEGORY_LABEL, SEVERITY_LABEL, type AuditFinding, type AuditSeverity } from "./content-audit";
import { LEARNING_LABEL, type LearningKind } from "./content-guidelines-model";
import { formatDateTime } from "./module-ui";
import type { ModuleRecord } from "./types";
import type { ContentGuidelinesApi } from "./use-content-guidelines";
import o from "./content-ops.module.css";

const ORDER: AuditSeverity[] = ["critical", "warning", "info"];
// Solo se muestra si hay cambios que tomar en cuenta al entregar.
export function ContentReview({ record, editable, aiReady, guidelines, onResolveWithAi, onResolution, onException }: {
  record: ModuleRecord; editable: boolean; aiReady: boolean; guidelines: ContentGuidelinesApi;
  onResolveWithAi: (finding: AuditFinding) => void;
  onResolution: (input: { auditId: string; finding: AuditFinding; how: "ia" | "manual"; note: string; learning: LearningKind }) => void;
  onException: (auditId: string, justification: string) => unknown;
}) {
  const { role:base } = useOsStore();
  const role=record.values.calendario?agencyRole(base):base;
  const runs = auditRuns(record.values);
  const run = runs.at(-1);
  const gate = auditGate(record.values,guidelines.reviewRevision);
  const resolutions = auditResolutions(record.values);
  const [resolving, setResolving] = useState<string | null>(null);
  const [how, setHow] = useState<"ia" | "manual">("manual");
  const [kind, setKind] = useState<LearningKind>("puntual");
  const [note, setNote] = useState("");
  const [justification, setJustification] = useState("");
  const canException = editable && canRegisterException(role);
  if (!run||gate.status==="missing") return null;
  const gateText = gate.status === "ok"
    ? gate.exception ? `Habilitado por excepción de ${gate.exception.actor}.` : "Podés ajustar el texto o confirmar el envío."
    : gate.message;
  return <section aria-labelledby={`review-${record.id}`}>
    <h3 id={`review-${record.id}`}>Antes de enviar</h3>
    <p className={o.gate} data-status={gate.status} role="status">{gateText}</p>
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
          </form> : <div className={o.actions}>{(aiReady||!sharedOpen())&&<button type="button" className={buttonClass("secondary", true)} disabled={!aiReady} title={aiReady ? undefined : "La asistencia de edición no está disponible."} onClick={() => onResolveWithAi(finding)}>Resolver con IA</button>}<button type="button" className={buttonClass("ghost", true)} onClick={() => { setResolving(finding.id); setHow("manual"); setKind("puntual"); }}>Registrar resolución</button></div> : null}
        </li>;
      })}</ul></div> : null; })}
      {gate.status === "blocked" ? canException ? <form className={o.exception} onSubmit={(event) => { event.preventDefault(); if (onException(run.id, justification)) setJustification(""); }}>
        <label>Excepción autorizada (PM o administrador)<textarea className={s.input} rows={2} value={justification} maxLength={600} onChange={(event) => setJustification(event.target.value)} placeholder="Por qué se envía igual: quién lo pidió, qué riesgo se acepta…" /></label>
        <button type="submit" className={buttonClass("secondary", true)} disabled={justification.trim().length < 15}>Registrar excepción</button>
      </form> : <p className={o.muted}>Corregí el contenido y volvé a enviarlo, o pedí a un PM que registre una excepción.</p> : null}
  </section>;
}
