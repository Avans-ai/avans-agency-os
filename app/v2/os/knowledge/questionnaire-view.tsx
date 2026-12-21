"use client";

import { ProfileAssistant } from "./profile-assistant";
import { sharedOpen } from "../shared-cache";
import { useEffect, useState } from "react";
import { PresentationView } from "./presentation/presentation-view";
import { IntakeView } from "./intake/intake-view";
import type { OsClient } from "../os-data";
import { useOsStore } from "../os-store";
import { buttonClass } from "../ui";
import {
  questionnaireTemplate,
  questionnaireProgress,
  type AnswerValue,
  type QuestionnaireQuestion,
} from "./questionnaire";
import { questionnaireToProposals } from "./proposals";
import { useKnowledge } from "./use-knowledge";
import m from "./knowledge.module.css";
import flow from "./profile-flow.module.css";

function legacyAnswerText(
  question: QuestionnaireQuestion,
  value: AnswerValue | undefined,
) {
  if (!Array.isArray(value)) return String(value ?? "");
  return value
    .map((row, index) => {
      if (!row || typeof row !== "object" || Array.isArray(row))
        return String(row ?? "");
      const entries = Object.entries(row).filter(
        ([key, item]) =>
          !key.startsWith("_") && item !== null && String(item).trim() !== "",
      );
      const parts = entries.map(([key, item]) => {
        const field = question.fields?.find(
          (candidate) => candidate.key === key,
        );
        const text = Array.isArray(item) ? item.join(", ") : String(item);
        return `${field?.label ?? key}: ${text}`;
      });
      return parts.length ? `Respuesta ${index + 1}: ${parts.join(" · ")}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

type QuestionnaireProps = {
  client: OsClient;
  compact?: boolean;
  presentationPrep?: boolean;
  embedded?: boolean;
};

export function QuestionnaireView(props: QuestionnaireProps) {
  const knowledge = useKnowledge(props.client);
  // Seed the draft once, after the saved snapshot is available. An update from
  // another session must never replace answers currently being edited.
  if (!knowledge.hydrated) return <p role="status">Cargando respuestas…</p>;
  return (
    <QuestionnaireForm
      key={props.client.slug}
      {...props}
      knowledge={knowledge}
    />
  );
}

function QuestionnaireForm({
  client,
  compact = false,
  presentationPrep = false,
  embedded = false,
  knowledge,
}: QuestionnaireProps & { knowledge: ReturnType<typeof useKnowledge> }) {
  const { k, editable, mutate, latest } = knowledge;
  const { notify } = useOsStore();
  const [responses, setResponses] = useState(k.questionnaire.responses);
  const [baseResponses, setBaseResponses] = useState(k.questionnaire.responses);
  const [importOpen, setImportOpen] = useState(false);
  const dirty = JSON.stringify(responses) !== JSON.stringify(baseResponses);
  useEffect(() => {
    if (!dirty || !sharedOpen()) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const leave = (e: MouseEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest("a,button[role=tab]") &&
        !window.confirm(
          "Tenés respuestas sin guardar. ¿Querés salir y descartarlas?",
        )
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", leave, true);
    };
  }, [dirty]);
  const progress = questionnaireProgress({ ...k.questionnaire, responses });

  function change(id: string, value: AnswerValue) {
    setResponses((current) => ({
      ...current,
      [id]: {
        ...(current[id] ?? {
          questionId: id,
          value: "",
          status: "unanswered",
          sourceReference: "",
          permission: "pending",
          clarification: "",
          updatedAt: "",
          updatedBy: "",
        }),
        value,
        status:
          typeof value === "string" && value.trim() ? "answered" : "unanswered",
        origin: "manual",
      },
    }));
  }

  function refreshResponses() {
    const saved = latest();
    setResponses(saved.questionnaire.responses);
    setBaseResponses(saved.questionnaire.responses);
  }

  function save() {
    if (JSON.stringify(responses) === JSON.stringify(baseResponses))
      return true;
    const ok = mutate((state, ctx) => {
      if (
        JSON.stringify(state.questionnaire.responses) !==
        JSON.stringify(baseResponses)
      ) {
        throw new Error(
          "Las respuestas cambiaron en otra sesión. Recargá antes de guardar para conservar ambos cambios.",
        );
      }
      return {
        ...state,
        questionnaire: {
          ...state.questionnaire,
          responses: Object.fromEntries(
            Object.entries(responses).map(([id, response]) => [
              id,
              JSON.stringify(response) === JSON.stringify(baseResponses[id])
                ? response
                : { ...response, updatedAt: ctx.at, updatedBy: ctx.actor },
            ]),
          ),
        },
      };
    });
    if (ok) refreshResponses();
    else
      notify(
        "No se pudieron guardar las respuestas. Revisá el aviso y volvé a intentar.",
        "error",
      );
    return ok;
  }

  function sendForReview() {
    if (!save()) return;
    if (mutate((state, ctx) => questionnaireToProposals(state, ctx))) {
      refreshResponses();
      notify(
        "Respuestas enviadas a revisión. Los cambios estructurados no se aplican sin aprobación.",
      );
    }
  }

  if (sharedOpen() && editable) {
    const priority = [
      "companyProfile.definition",
      "companyProfile.coverage",
      "companyProfile.tagline",
    ];
    const all = questionnaireTemplate.sections.flatMap(
      (section) => section.questions,
    );
    function field(q: QuestionnaireQuestion) {
      const custom =
        q.id === "companyProfile.coverage"
          ? "¿A qué zonas llegan?"
          : q.id === "companyProfile.tagline"
            ? "¿Qué frase identifica a la marca?"
            : q.label;
      return (
        <label className={flow.question} key={q.id}>
          <span>{custom}</span>
          <textarea
            rows={3}
            value={legacyAnswerText(q, responses[q.id]?.value)}
            placeholder="Escribí lo que sepas…"
            onChange={(event) => change(q.id, event.target.value)}
          />
        </label>
      );
    }
    return (
      <section className={flow.flow} aria-label="Preparar ficha">
        <div className={flow.card}>
          <header className={flow.head}>
            <h3>Información del cliente</h3>
            <span>
              {progress.answered} de {progress.total} respuestas
            </span>
          </header>
          <p>
            Empezá con lo que tengas. Podés subir material, responder preguntas
            o aprovechar las publicaciones aprobadas.
          </p>
          <IntakeView
            client={client}
            quick
            beforeReview={save}
            onResponsesChanged={refreshResponses}
          />
          <div className={flow.questions}>
            {priority
              .map((id) => all.find((q) => q.id === id))
              .map((q) => (q ? field(q) : null))}
          </div>
          <details className={flow.extra}>
            <summary>
              Ver las demás preguntas ({all.length - priority.length})
            </summary>
            {questionnaireTemplate.sections.map((section) => {
              const rest = section.questions.filter(
                (q) => !priority.includes(q.id),
              );
              return rest.length ? (
                <section key={section.id}>
                  <h4>{section.label}</h4>
                  <div className={flow.more}>{rest.map(field)}</div>
                </section>
              ) : null;
            })}
          </details>
          <div className={flow.actions}>
            <button
              type="button"
              className={buttonClass("secondary", true)}
              onClick={save}
              disabled={!dirty}
            >
              Guardar respuestas
            </button>
            <span>
              {dirty ? "Cambios sin guardar" : "Las preguntas son opcionales"}
            </span>
          </div>
        </div>
        <ProfileAssistant
          client={client}
          responses={responses}
          save={save}
          sendForReview={sendForReview}
        />
        <details
          className={flow.extra}
          onToggle={(e) => setImportOpen(e.currentTarget.open)}
        >
          <summary>Importación avanzada y fuentes procesadas</summary>
          {importOpen && (
            <IntakeView
              client={client}
              beforeReview={save}
              onResponsesChanged={refreshResponses}
            />
          )}
        </details>
        {presentationPrep && (
          <PresentationView client={client} beforeGenerate={save} />
        )}
      </section>
    );
  }

  return (
    <div className={m.root}>
      {!embedded ? (
        <header className={m.docHead}>
          <div>
            <p className={m.eyebrowDoc}>Relevamiento inicial</p>
            <h2>Cuestionario inicial · {client.name}</h2>
            <p>
              Preguntas simples para conocer la empresa. Respondé con tus
              palabras; no hace falta completar fichas técnicas.
            </p>
          </div>
        </header>
      ) : null}

      <section
        className={m.questionnaireProgress}
        aria-label="Progreso del cuestionario"
      >
        <div>
          <strong>
            {progress.answered} de {progress.total} preguntas respondidas
          </strong>
        </div>
        <progress
          aria-label={`${progress.answered} de ${progress.total} preguntas respondidas`}
          className={m.progress}
          max={progress.total || 1}
          value={progress.answered}
        />
      </section>

      {editable ? (
        <details
          className={m.questions}
          open={importOpen}
          onToggle={(event) => setImportOpen(event.currentTarget.open)}
        >
          <summary>Importar información desde documentos o fuentes</summary>
          <div>
            <IntakeView
              client={client}
              beforeReview={save}
              onResponsesChanged={refreshResponses}
            />
          </div>
        </details>
      ) : null}

      <div className={m.questionnaireSections}>
        {questionnaireTemplate.sections.map((section) => {
          const sectionProgress = progress.sections.find(
            (item) => item.id === section.id,
          );
          return (
            <section
              className={m.questionnaireSection}
              key={section.id}
              id={`questionnaire-${section.id}`}
            >
              <header>
                <div>
                  <h3>{section.label}</h3>
                </div>
                <span className={m.questionnaireCount}>
                  {sectionProgress?.answered ?? 0}/
                  {sectionProgress?.total ?? section.questions.length}
                </span>
              </header>
              <div className={m.questionnaireQuestions}>
                {section.questions.map((question) => {
                  const response = responses[question.id];
                  const value = legacyAnswerText(question, response?.value);
                  return (
                    <article className={m.questionnaireCard} key={question.id}>
                      <label htmlFor={`question-${question.id}`}>
                        <strong>{question.label}</strong>
                      </label>
                      {question.helpText ? <p>{question.helpText}</p> : null}
                      <textarea
                        id={`question-${question.id}`}
                        aria-label={question.label}
                        disabled={!editable}
                        value={value}
                        placeholder="Escribí tu respuesta acá…"
                        onChange={(event) =>
                          change(question.id, event.target.value)
                        }
                      />
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {editable ? (
        <div className={m.questionnaireActions}>
          <button className={buttonClass("secondary")} onClick={save}>
            Guardar respuestas
          </button>
          <button
            className={buttonClass(compact ? "dark" : "primary")}
            onClick={sendForReview}
          >
            Enviar respuestas a revisión
          </button>
        </div>
      ) : (
        <p className={m.muted}>
          Este cuestionario está disponible en modo lectura para tu perfil.
        </p>
      )}

      {editable && presentationPrep ? (
        <PresentationView client={client} beforeGenerate={save} />
      ) : null}
    </div>
  );
}
