"use client";

import { useState } from "react";
import { Check, Copy, LockKeyhole, ArrowUpRight, CalendarDays } from "lucide-react";
import { useUnsavedChanges } from "../navigation/back";
import { useOsStore } from "../os-store";
import { buttonClass } from "../ui";
import { todayIso } from "../metrics/period";
import {
  contentTransitions,
  clientDraft,
  contentState,
  getContentActions,
  isDesignReview,
  nextDesignVersion,
  safeContentUrl,
  type ContentAction,
  type ContentRole,
} from "./content-workflow";
import { pieceFormats, formatShape } from "./content-channels";
import { productionStep, productionLabel, steps, teamRoles, allowed } from "./production";
import { ProductionAssist } from "./production-assist";
import type { ModuleRecord } from "./types";
import type { useContentOperations } from "./use-content-operations";
import p from "./production.module.css";

type Operations = ReturnType<typeof useContentOperations>;
const pretty = (s?: string) => (s ? s.split("-").reverse().join("/") : "Pendiente");
const primary = buttonClass("primary", true),
  secondary = buttonClass("secondary", true);
function CopyDraft({ record }: { record: ModuleRecord }) {
  const { notify } = useOsStore();
  const text = clientDraft(record.values);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      notify("Copiaste solo el texto para el cliente.", "success");
    } catch {
      notify("Seleccioná el texto para copiarlo a mano.", "error");
    }
  }
  return (
    <details className={p.public}>
      <summary>Propuesta para el cliente</summary>
      <p className={p.copy}>{text}</p>
      <button type="button" className={secondary} onClick={copy}>
        <Copy size={14} />
        Copiar propuesta
      </button>
    </details>
  );
}
function Brief({
  record,
  ops,
  editable,
  busy,
  dirty,
  onChange,
}: {
  record: ModuleRecord;
  ops: Operations;
  editable: boolean;
  busy: boolean;
  dirty: boolean;
  onChange: (dirty: boolean) => void;
}) {
  const v = record.values,
    video = Object.values(pieceFormats(v)).some((f) => formatShape(f) === "video");
  const [brief, setBrief] = useState(v.preIndicaciones || ""),
    [script, setScript] = useState(v.preGuion || "");
  const [refs, setRefs] = useState(v.preReferencias || "");
  const canEdit = editable && v.estado === "Preproducción";
  function save() {
    if (ops.savePreproduction(record, { preIndicaciones: brief, preReferencias: refs, preGuion: script }))
      onChange(false);
  }
  return (
    <div className={p.internal}>
      <strong>
        <LockKeyhole size={14} /> Solo para Diseño / Edición
      </strong>
      {canEdit ? (
        <>
          <label className={p.field}>
            Indicaciones internas
            <textarea
              rows={4}
              maxLength={5000}
              value={brief}
              placeholder={v.brief || "Jerarquía, estilo y composición"}
              onChange={(e) => {
                setBrief(e.target.value);
                onChange(true);
              }}
            />
          </label>
          {v.brief && !brief && (
            <button
              className={secondary}
              type="button"
              onClick={() => {
                setBrief(v.brief);
                onChange(true);
              }}
            >
              Tomar indicaciones del borrador
            </button>
          )}
          {video && (
            <label className={p.field}>
              Guion del video
              <textarea
                rows={4}
                maxLength={4000}
                value={script}
                onChange={(e) => {
                  setScript(e.target.value);
                  onChange(true);
                }}
              />
            </label>
          )}
          <label className={p.field}>
            Referencias creativas
            <textarea
              rows={2}
              maxLength={2000}
              value={refs}
              onChange={(e) => {
                setRefs(e.target.value);
                onChange(true);
              }}
            />
          </label>
          <ProductionAssist
            slug={record.client}
            id={record.id}
            task="brief"
            disabled={busy}
            notes={brief}
            apply={(r) => {
              setBrief(r.texto);
              if (video && r.guion) setScript(r.guion);
              onChange(true);
            }}
          />
          <button type="button" className={secondary} disabled={busy || !dirty} onClick={save}>
            Guardar brief
          </button>
        </>
      ) : (
        <>
          {[v.preIndicaciones, v.preGuion, v.preReferencias, v.preDimensiones].filter(Boolean).map((x, i) => (
            <p className={p.copy} key={i}>
              {x}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
function Deadlines({
  record,
  ops,
  pm,
  busy,
}: {
  record: ModuleRecord;
  ops: Operations;
  pm: boolean;
  busy: boolean;
}) {
  const v = record.values;
  const [start, setStart] = useState(v.inicioMaximo || ""),
    [end, setEnd] = useState(v.finalMaximo || "");
  const dirty = start !== (v.inicioMaximo || "") || end !== (v.finalMaximo || "");
  useUnsavedChanges("dates-" + record.id, dirty);
  return (
    <details className={p.dates} open={pm && !v.inicioMaximo}>
      <summary>
        <CalendarDays size={15} /> Plazos de producción · PM
      </summary>
      {pm ? (
        <div className={p.group}>
          <div className={p.grid}>
            <label className={p.field}>
              Inicio máximo
              <input type="date" max={v.fecha} value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className={p.field}>
              Final máximo
              <input
                type="date"
                min={start}
                max={v.fecha}
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
          </div>
          <ProductionAssist
            slug={record.client}
            id={record.id}
            task="dates"
            disabled={busy}
            apply={(r) => {
              setStart(r.inicio || "");
              setEnd(r.fin || "");
            }}
          />
          <button
            type="button"
            disabled={busy || !dirty || !start || !end}
            className={secondary}
            onClick={() => ops.saveDeadlines(record, start, end)}
          >
            Guardar plazos
          </button>
        </div>
      ) : (
        <p>
          Inicio · {pretty(v.inicioMaximo)}
          <br />
          Final · {pretty(v.finalMaximo)}
        </p>
      )}
    </details>
  );
}

type Props = {
  record: ModuleRecord;
  ops: Operations;
  role: ContentRole;
  editable: boolean;
  date: string;
  time: string;
  setDate: (x: string) => void;
  setTime: (x: string) => void;
  busy: boolean;
  confirming: boolean;
  onAct: (action: ContentAction, extra: { comment: string; patch: Record<string, string> }) => Promise<boolean>;
};
export function ProductionPanel({
  record,
  ops,
  role,
  editable,
  busy,
  date,
  time,
  setDate,
  setTime,
  onAct,
  confirming,
}: Props) {
  const v = record.values,
    state = contentState(record);
  const index = productionStep(state, v.returnState);
  const [title, owner, help] = steps[index];
  const events = contentTransitions(record);
  const last = events.at(-1);
  const [comment, setComment] = useState(""),
    [url, setUrl] = useState(""),
    [version, setVersion] = useState(index === 3 && state === "Ajustes" ? nextDesignVersion(record) : "v1");
  const [briefDirty, setBriefDirty] = useState(false);
  const [open, setOpen] = useState(true);
  const actions = editable ? getContentActions(record, role) : [];
  const delivery = state === "Producción de diseño" || (state === "Ajustes" && isDesignReview(record));
  const active = actions.length > 0;
  const needsBrief = state === "Preproducción";
  const waiting = state === "Información del cliente";
  const final = state === "Aprobación final del cliente";
  const [running, setRunning] = useState(false);
  useUnsavedChanges("prod-" + record.id, !!(briefDirty || comment.trim() || url.trim()));
  const lock = busy || running;
  async function run(id: ContentAction) {
    if (lock || briefDirty) return;
    setRunning(true);
    try {
      const patch: Record<string, string> = delivery
        ? { archivoDiseno: url.trim(), version: version.trim() || "v1" }
        : id === "schedule"
          ? { fecha: date, hora: time }
          : {};
      if (await onAct(id, { comment, patch })) {
        setComment("");
        setUrl("");
      }
    } finally {
      setRunning(false);
    }
  }
  return (
    <section className={p.panel} aria-label="Proceso de producción">
      <div className={p.head}>
        <h3>Validación</h3>
        <span className={p.pill} data-ok={index === 7}>
          {index + 1} de 8
        </span>
      </div>
      <ol className={p.stepper}>
        {steps.map(([label, who], i) => {
          const current = i === index;
          return (
            <li key={label} data-done={i < index} aria-current={current ? "step" : undefined}>
              <span className={p.dot}>{i < index ? <Check size={13} /> : i + 1}</span>
              {current ? (
                <button
                  type="button"
                  className={p.toggle}
                  data-current-stage="true"
                  aria-expanded={open}
                  aria-controls={"prod-" + record.id}
                  onClick={() => setOpen(!open)}
                >
                  {title}
                  <small>
                    {teamRoles[owner].name} · {open ? "Ocultar" : "Ver tarea"}
                  </small>
                </button>
              ) : (
                <span className={p.inactive}>
                  {label}
                  <small>{teamRoles[who].name}</small>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <div id={"prod-" + record.id} hidden={!open} inert={!open}>
        <div className={p.task}>
          <div className={p.head}>
            <strong>{productionLabel(state)}</strong>
            <small>{teamRoles[owner].name}</small>
          </div>
          {waiting ? (
            <p className={p.warning}>
              {todayIso() > v.infoHasta ? "Plazo vencido" : "Seguimiento del CM"} · {pretty(v.infoHasta)} · 3
              días hábiles
            </p>
          ) : (
            <p>
              {needsBrief
                ? "Con el borrador aprobado, guardá las indicaciones internas antes de pasar la pieza."
                : state === "Ajustes"
                  ? "Aplicá la devolución y volvé a enviar a revisión interna."
                  : help}
            </p>
          )}
          {last?.comment && (
            <div className={p.feedback}>
              <strong>{last.actor}</strong>
              <p className={p.copy}>{last.comment}</p>
            </div>
          )}
          {index === 2 && !needsBrief && <CopyDraft record={record} />}
          {(needsBrief || index >= 3) && (
            <Brief
              record={record}
              ops={ops}
              editable={active}
              busy={lock}
              dirty={briefDirty}
              onChange={setBriefDirty}
            />
          )}
          {safeContentUrl(v.archivoDiseno) && (
            <a className={p.design} href={v.archivoDiseno} target="_blank" rel="noreferrer">
              Ver entrega · {v.version}
              <ArrowUpRight size={15} />
            </a>
          )}
          {active && (
            <>
              {delivery && (
                <>
                  <label className={p.field}>
                    Enlace a la pieza
                    <input
                      type="url"
                      placeholder="https://"
                      value={url}
                      maxLength={1200}
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  </label>
                  <label className={p.field}>
                    Versión
                    <input value={version} maxLength={30} onChange={(e) => setVersion(e.target.value)} />
                  </label>
                </>
              )}
              {index === 6 && (
                <>
                  <div className={p.grid}>
                    <label className={p.field}>
                      Fecha programada
                      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                    </label>
                    <label className={p.field}>
                      Hora programada
                      <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                    </label>
                  </div>
                  <small>Este registro no publica en redes.</small>
                </>
              )}
              {!needsBrief && (
                <ProductionAssist
                  slug={record.client}
                  task="note"
                  id={record.id}
                  notes={comment}
                  disabled={lock}
                  apply={(r) => setComment(r.texto)}
                />
              )}
              <label className={p.field}>
                {waiting ? "Información recibida" : delivery ? "Nota para el CM" : "Nota interna"}
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={comment}
                  placeholder={
                    index === 0
                      ? "Si falta información, anotá qué vas a pedir."
                      : "Agregá indicaciones o una devolución."
                  }
                  onChange={(e) => setComment(e.target.value)}
                />
              </label>
              {final && <small>La aprobación se verifica fuera de Avans OS.</small>}
              {actions.map(({ id, label }, i) => (
                <button
                  key={id}
                  className={i === 0 ? primary : secondary}
                  type="button"
                  disabled={
                    lock ||
                    briefDirty ||
                    (delivery && (!safeContentUrl(url) || !version.trim())) ||
                    (index === 6 && (!time || !date))
                  }
                  onClick={() => run(id)}
                >
                  {confirming && ["submit", "resubmit"].includes(id) && index === 0
                    ? "Confirmar envío al gestor"
                    : label}
                </button>
              ))}
            </>
          )}
          {!active && index !== 7 && <small>El próximo paso le corresponde a {teamRoles[owner].label}.</small>}
        </div>
      </div>
      <Deadlines
        record={record}
        ops={ops}
        pm={editable && allowed(role, "pm") && index < 7}
        busy={lock || briefDirty}
      />
    </section>
  );
}
