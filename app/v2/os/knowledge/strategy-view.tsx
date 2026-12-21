"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  PenLine,
  Quote,
  ScanLine,
  SlidersHorizontal,
} from "lucide-react";
import { OSSidePanel } from "../overlays";
import { buttonClass } from "../ui";
import {
  chapterTitles,
  chapters,
  questions,
  questionState,
  type Chapter,
  type SavedCampaign,
  type Campaign,
} from "./strategy";
import {
  questionnaireTemplate,
  type QuestionnaireInstance,
  type QuestionnaireQuestion,
  type AnswerValue,
} from "./questionnaire";
import s from "./strategy.module.css";
type Responses = QuestionnaireInstance["responses"];
function answerText(
  question: QuestionnaireQuestion,
  value: AnswerValue | undefined,
) {
  if (!Array.isArray(value)) return String(value ?? "");
  return value
    .map((row) =>
      typeof row === "string"
        ? row
        : Object.entries(row)
            .filter(
              ([k, v]) => !k.startsWith("_") && v != null && String(v).trim(),
            )
            .map(
              ([k, v]) =>
                (question.fields?.find((f) => f.key === k)?.label ?? k) +
                " · " +
                String(v),
            )
            .join(" · "),
    )
    .join("\n\n");
}
export function Overview({
  responses,
  open,
}: {
  responses: Responses;
  open: () => void;
}) {
  const { done, collected } = questionState(responses);
  return (
    <button className={s.summary} type="button" onClick={open}>
      <span className={s.eyebrow}>
        Cuestionario <ArrowUpRight size={17} />
      </span>
      <span className={s.summaryBody}>
        <span className={s.dial}>
          <svg
            width="120"
            height="120"
            viewBox="0 0 120 120"
            aria-hidden="true"
          >
            <circle
              cx="60"
              cy="60"
              r="51"
              stroke="#ffffff22"
              strokeWidth="8"
              fill="none"
            />
            <circle
              cx="60"
              cy="60"
              r="51"
              fill="none"
              stroke="#fc7657"
              strokeWidth="8"
              pathLength="100"
              strokeLinecap={done.length ? "round" : "butt"}
              strokeDasharray={(100 * done.length) / questions.length + " 100"}
              transform="rotate(-90 60 60)"
            />
          </svg>
          <strong>
            {done.length}
            <small>de {questions.length}</small>
          </strong>
        </span>
        <span className={s.counts}>
          <span>
            <b>{collected}</b> Desde fuentes
          </span>
          <span>
            <b>{done.length - collected}</b> Manuales
          </span>
          <span>
            <b>{questions.length - done.length}</b> Sin respuesta
          </span>
        </span>
      </span>
      <span className={s.open}>
        {done.length ? "Revisar respuestas" : "Responder a mano"}
        <ArrowRight size={17} />
      </span>
    </button>
  );
}
export function AnswerGuide({
  responses,
  onChange,
  save,
  close,
  dirty,
  disabled = false,
}: {
  responses: Responses;
  onChange: (id: string, text: string) => void;
  save: () => boolean;
  close: () => void;
  dirty: boolean;
  disabled?: boolean;
}) {
  const progress = questionState(responses);
  const [filter, setFilter] = useState<"all" | "answered" | "missing">("all");
  const [id, setId] = useState(
    progress.done.find((q) => responses[q.id].origin === "source")?.id ??
      "companyProfile.definition",
  );
  const set =
    filter === "all"
      ? questions
      : filter === "answered"
        ? progress.done
        : progress.missing;
  const q = questions.find((x) => x.id === id) ?? questions[0];
  const list = set.includes(q)
    ? set
    : [...set, q].sort((a, b) => questions.indexOf(a) - questions.indexOf(b));
  const cursor = list.indexOf(q),
    response = responses[q.id];
  const go = (step: number) => {
    const target = list[cursor + step];
    if (target) setId(target.id);
  };
  const name =
    q.id === "companyProfile.location"
      ? "¿Dónde opera la empresa?"
      : q.id === "companyProfile.coverage"
        ? "¿A qué zonas llegan?"
        : q.id === "companyProfile.tagline"
          ? "¿Qué frase identifica a la marca?"
          : q.label;
  function leave() {
    if (!dirty || window.confirm("¿Descartar los cambios sin guardar?"))
      close();
  }
  return (
    <OSSidePanel
      label="Editar cuestionario"
      heading={<h2>Cuestionario</h2>}
      wide
      onClose={leave}
      persistentFooter
      footer={
        <div className={s.footer}>
          <button
            type="button"
            className={buttonClass("ghost")}
            onClick={leave}
          >
            Cerrar
          </button>
          <button
            type="button"
            className={buttonClass("primary")}
            disabled={!dirty}
            onClick={() => {
              if (save()) close();
            }}
          >
            Guardar respuestas
          </button>
        </div>
      }
    >
      <div className={s.stack}>
        <div className={s.filters}>
          {(
            [
              ["all", "Todas", questions],
              ["answered", "Respondidas", progress.done],
              ["missing", "Sin respuesta", progress.missing],
            ] as const
          ).map(([key, label, qs]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              disabled={!qs.length}
              onClick={() => {
                setFilter(key);
                setId(qs[0].id);
              }}
            >
              {label} · {qs.length}
            </button>
          ))}
        </div>
        <label className={s.select}>
          <SlidersHorizontal size={16} />
          Ir a una pregunta
          <select
            aria-label="Ir a una pregunta"
            value={id}
            onChange={(e) => setId(e.target.value)}
          >
            {questionnaireTemplate.sections.map((block) => (
              <optgroup label={block.label} key={block.id}>
                {block.questions
                  .filter((t) => list.includes(t))
                  .map((t) => (
                    <option value={t.id} key={t.id}>
                      {progress.done.includes(t) ? "✓ " : ""}
                      {t.id === "companyProfile.location"
                        ? "¿Dónde opera la empresa?"
                        : t.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <div className={s.guide}>
          <span className={s.eyebrow}>
            {
              questionnaireTemplate.sections.find((b) => b.id === q.sectionId)
                ?.label
            }{" "}
            · {cursor + 1} de {list.length}
          </span>
          <label>
            <strong>{name}</strong>
            <textarea
              key={q.id}
              aria-label={name}
              rows={5}
              maxLength={12000}
              value={answerText(q, response?.value)}
              onChange={(e) => onChange(q.id, e.target.value)}
              disabled={disabled}
              placeholder="Escribí lo que sabés o dejalo para después."
            />
          </label>
          {response?.origin === "source" ? (
            <blockquote>
              <Quote size={14} /> {response.excerpt}
              <cite>
                {response.extractedBy === "claude" ? "Claude" : "Documento"} ·{" "}
                {response.sourceReference} · Para revisar
              </cite>
            </blockquote>
          ) : (
            <p>
              {response?.value ? "Respuesta manual" : "Opcional"}
              {response?.permission === "confidential" ? " · Confidencial" : ""}
            </p>
          )}
        </div>
        <div className={s.footer}>
          <button
            className={buttonClass("secondary", true)}
            type="button"
            disabled={cursor === 0}
            onClick={() => go(-1)}
          >
            <ChevronLeft size={16} />
            Anterior
          </button>
          <button
            type="button"
            className={buttonClass("dark", true)}
            disabled={cursor === list.length - 1}
            onClick={() => go(1)}
          >
            Siguiente
            <ChevronRight size={16} />
          </button>
        </div>
        {dirty && <p role="status">Cambios sin guardar</p>}
      </div>
    </OSSidePanel>
  );
}
const intro = {
  discovery: "Qué ofrece la marca y a quién le resuelve un problema.",
  benchmark: "Qué hacen los referentes y dónde hay lugar para diferenciarse.",
  plan: "Qué comunicar, por qué canal y cómo medir el resultado.",
};
const titles: Record<string, string> = {
  business: "El negocio",
  offer: "Oferta",
  audience: "Público",
  obstacle: "Barrera de compra",
  opportunity: "Oportunidad a explorar",
  brand: "Referente",
  practice: "Qué hace",
  learning: "Cómo diferenciarse",
  positioning: "Posicionamiento",
  objective: "Objetivo",
  indicator: "Indicador",
  channel: "Canal",
  action: "Próxima acción",
  tone: "Tono de comunicación",
};
export const modulePath = (slug: string, part: Chapter) =>
  "/v2/clientes/" +
  slug +
  "?view=" +
  (part === "discovery" ? "ficha&ficha=discovery" : part);
function Illustration({ part }: { part: Chapter }) {
  return (
    <svg className={s.illustration} viewBox="0 0 108 76" aria-hidden="true">
      {part === "discovery" ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          {[32, 24, 16, 8].map((r, i) => (
            <circle key={r} opacity={0.34 + i * 0.2} cx={53} cy={38} r={r} />
          ))}
          <path d="M53 38 77 14M53 1v11m0 52v11M16 38h12m50 0h13" />
          <circle cx={68} cy="23" r="4.8" fill="currentColor" />
        </g>
      ) : part === "benchmark" ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="41" cy="38" r="27" />
          <circle cx="67" cy="38" r="27" />
          {[19, 24, 29, 34, 39, 44, 49, 54, 59].map((y, i) => (
            <path
              key={y}
              d={
                "M" +
                (46 + Math.abs(i - 4)) +
                " " +
                y +
                "l" +
                (17 - Math.abs(i - 4) * 2) +
                " -5"
              }
            />
          ))}
        </g>
      ) : (
        <g fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M15 64V49h15v15m9 0V39h15v25m9 0V25h15v39" opacity=".52" />
          <path d="M9 65h84M14 35l24-13 13 3 30-17M69 7h15v14" />
        </g>
      )}
    </svg>
  );
}
export function StrategyDeck({
  draft,
  slug,
  edit,
  apply,
}: {
  draft?: SavedCampaign;
  slug?: string;
  edit: (part: Chapter, data: Campaign) => boolean;
  apply?: (part: Chapter) => boolean;
}) {
  const [part, set] = useState<Chapter | null>(null);
  const [editing, change] = useState<Campaign | null>(null);
  const [error, tell] = useState("");
  function close() {
    if (editing && !window.confirm("¿Descartar los cambios del informe?"))
      return;
    change(null);
    set(null);
    tell("");
  }
  const values = editing || draft?.data;
  const records =
    values && part
      ? part === "benchmark"
        ? values.benchmark
        : [values[part]].filter(Boolean)
      : [];
  const empty =
    part === "benchmark"
      ? "Para comparar marcas, subí una fuente que nombre a un competidor o referente y describa lo que hace."
      : "Subí una presentación del negocio o respondé el cuestionario para empezar.";
  return (
    <section className={s.stack} aria-label="Informes estratégicos">
      <div className={s.heading}>
        <h3>Informes estratégicos</h3>
        {draft && (
          <span>
            {draft.outdated
              ? "Las fuentes cambiaron. Revisá los borradores."
              : "Generados con Claude · " +
                new Date(draft.at).toLocaleDateString("es-AR")}
          </span>
        )}
      </div>
      <div className={s.deck}>
        {chapters.map((key, i) => {
          const data = draft?.data;
          const summary =
            key === "discovery"
              ? data?.discovery?.business
              : key === "benchmark"
                ? data?.benchmark[0]?.practice
                : data?.plan?.objective;
          const ready = draft?.applied[key] && slug;
          const body = (
            <>
              <span className={s.art}>
                <span>0{i + 1}</span>
                <Illustration part={key} />
                <ArrowUpRight size={18} />
              </span>
              <strong>{chapterTitles[key]}</strong>
              <span className={s.blurb}>{summary || intro[key]}</span>
              <span className={s.state}>
                {ready
                  ? "Abrir documento"
                  : summary
                    ? draft?.edited[key]
                      ? "Borrador editado"
                      : "Revisar borrador"
                    : draft
                      ? "Falta información"
                      : slug
                        ? "Abrir y editar"
                        : "Ver alcance"}{" "}
                <ArrowRight size={15} />
              </span>
            </>
          );
          return ready || (!draft && slug) ? (
            <Link
              key={key}
              data-kind={key}
              className={s.cover}
              href={modulePath(slug!, key)}
            >
              {body}
            </Link>
          ) : (
            <button
              key={key}
              type="button"
              className={s.cover}
              data-kind={key}
              onClick={() => set(key)}
            >
              {body}
            </button>
          );
        })}
      </div>
      {part && (
        <OSSidePanel
          label={chapterTitles[part]}
          wide
          heading={<h2>{chapterTitles[part]}</h2>}
          onClose={close}
          persistentFooter
          footer={
            <div className={s.footer}>
              {error && <p role="alert">{error}</p>}
              {editing ? (
                <>
                  <button
                    className={buttonClass("ghost")}
                    type="button"
                    onClick={() => change(null)}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className={buttonClass("primary")}
                    onClick={() => {
                      if (edit(part, editing)) {
                        change(null);
                        tell("");
                      } else
                        tell(
                          "Revisá los campos obligatorios antes de guardar.",
                        );
                    }}
                  >
                    Guardar cambios
                  </button>
                </>
              ) : (
                <>
                  {records.length && draft ? (
                    <button
                      type="button"
                      className={buttonClass("secondary")}
                      onClick={() => change(structuredClone(draft.data))}
                    >
                      <PenLine size={16} />
                      Editar borrador
                    </button>
                  ) : null}
                  {apply && records.length ? (
                    <button
                      type="button"
                      className={buttonClass("primary")}
                      onClick={() => {
                        if (apply(part)) close();
                        else
                          tell(
                            "Revisá el estado del documento. No se reemplazaron datos existentes.",
                          );
                      }}
                    >
                      <Check size={16} />
                      Incorporar al módulo
                    </button>
                  ) : slug ? (
                    <Link
                      className={buttonClass("dark")}
                      href={modulePath(slug, part)}
                    >
                      Abrir módulo
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className={buttonClass("dark")}
                      onClick={close}
                    >
                      Cerrar
                    </button>
                  )}
                </>
              )}
            </div>
          }
        >
          <div className={s.stack}>
            <span className={s.eyebrow}>
              {records.length
                ? "Borrador para revisar"
                : "Información pendiente"}
            </span>
            {draft?.outdated && (
              <p role="status">
                La información cambió desde que se generó este borrador.
                Revisalo antes de incorporarlo.
              </p>
            )}
            {!records.length && <p>{draft ? empty : intro[part]}</p>}
            {records.map(
              (r, index) =>
                r && (
                  <article className={s.report} key={index}>
                    {Object.entries(r)
                      .filter(([key, v]) => !!titles[key] && (editing || v))
                      .map(([key, v]) =>
                        editing && key !== "brand" ? (
                          <label key={key}>
                            {titles[key]}
                            <textarea
                              rows={3}
                              maxLength={900}
                              value={v}
                              onChange={(e) => {
                                const next = structuredClone(editing);
                                const row =
                                  part === "benchmark"
                                    ? next.benchmark[index]
                                    : next[part];
                                if (row) {
                                  Object.assign(row, { [key]: e.target.value });
                                  change(next);
                                }
                              }}
                            />
                          </label>
                        ) : (
                          <div key={key}>
                            <small>{titles[key]}</small>
                            <p>{v}</p>
                          </div>
                        ),
                      )}
                    <blockquote>
                      <Quote size={16} /> {r.quote}
                      <cite>{draft?.labels[r.source]}</cite>
                    </blockquote>
                  </article>
                ),
            )}
            {!!apply && !!records.length && (
              <p>
                Se agregan borradores al módulo. Se conservan los datos
                existentes y la validación queda a cargo del equipo.
              </p>
            )}
          </div>
        </OSSidePanel>
      )}
    </section>
  );
}
export function AnalysisPanel({
  children,
  busy,
  status,
}: {
  children: ReactNode;
  busy: boolean;
  status: string;
}) {
  return busy ? (
    <div className={s.scanning} role="status">
      <ScanLine size={38} />
      <strong>{status}</strong>
      <p>Esperá a que termine para salir de la ficha.</p>
    </div>
  ) : (
    children
  );
}
