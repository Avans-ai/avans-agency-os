"use client";
import { useState } from "react";
import Link from "next/link";
import { Sparkles, ScanLine } from "lucide-react";
import {
  Overview,
  AnalysisPanel,
  AnswerGuide,
  StrategyDeck,
} from "../../os/knowledge/strategy-view";
import { editStrategy, startStrategy } from "../../os/knowledge/strategy";
import type { KnowledgeState } from "../../os/knowledge/types";
import type { DraftSource } from "../../os/knowledge/profile-draft";
import { buttonClass } from "../../os/ui";
import s from "../../os/knowledge/strategy.module.css";
export function ExampleStrategy({
  initial,
  sources,
}: {
  initial: KnowledgeState;
  sources: DraftSource[];
}) {
  const [k, set] = useState(initial);
  const [answers, update] = useState(k.questionnaire.responses);
  const [open, show] = useState(false),
    [working, start] = useState(false),
    [err, tell] = useState("");
  const ctx = () => ({
    actor: "Prueba de Taller Nube",
    at: new Date().toISOString(),
  });
  async function analyze() {
    if (working) return;
    start(true);
    tell("");
    try {
      const response = await fetch("/api/client-profile/example/strategy", {
        method: "POST",
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok)
        throw Error(body.message || "No se pudo abrir el ejemplo.");
      const next = startStrategy(
        initial,
        body.data,
        sources,
        ctx(),
        "Taller Nube",
      );
      set(next);
      update(next.questionnaire.responses);
    } catch (e) {
      tell(e instanceof Error ? e.message : "Error de análisis.");
    } finally {
      start(false);
    }
  }
  return (
    <main
      className={s.stack}
      style={{
        padding: "clamp(12px, 3vw, 42px)",
        paddingInlineEnd: "var(--os-idea-gutter, clamp(12px, 3vw, 42px))",
        maxWidth: 1280,
        margin: "0 auto",
      }}
    >
      <Link href="/v2/clientes">← Volver a Clientes</Link>
      <AnalysisPanel
        busy={working}
        status="Claude está preparando la estrategia de Taller Nube…"
      >
        <div className={s.hero}>
          <div className={s.start}>
            <div>
              <span className={s.eyebrow}>
                <ScanLine size={17} />
                Cliente ficticio
              </span>
              <h1 style={{ margin: "6px 0" }}>Taller Nube</h1>
              <p>
                {k.strategyDraft
                  ? "Revisá las respuestas y editá cada informe. Tus cambios en el ejemplo se reinician al recargar."
                  : "Solo se analizan estos tres textos ficticios. La primera consulta consume saldo, después se reutiliza el resultado."}
              </p>
            </div>
            {sources.map((t) => (
              <details key={t.id}>
                <summary style={{ cursor: "pointer" }}>{t.label}</summary>
                <p>{t.text}</p>
              </details>
            ))}
            {!k.strategyDraft && (
              <button
                className={buttonClass("primary")}
                type="button"
                onClick={analyze}
              >
                <Sparkles size={17} />
                Generar ficha e informes
              </button>
            )}
            {err && <p role="alert">{err}</p>}
          </div>
          {k.strategyDraft ? (
            <Overview
              responses={k.questionnaire.responses}
              open={() => {
                update(k.questionnaire.responses);
                show(true);
              }}
            />
          ) : (
            <div className={s.summary}>
              <span className={s.eyebrow}>Punto de partida</span>
              <span style={{ fontSize: 25 }}>
                Una respuesta del cliente, un brief y una publicación aprobada.
              </span>
              <span className={s.open}>
                Todas las propuestas quedan en borrador.
              </span>
            </div>
          )}
        </div>
        <StrategyDeck
          draft={k.strategyDraft}
          edit={(part, data) => {
            try {
              set(editStrategy(k, part, data, ctx()));
              return true;
            } catch {
              return false;
            }
          }}
        />
        {open && (
          <AnswerGuide
            responses={answers}
            dirty={
              JSON.stringify(answers) !==
              JSON.stringify(k.questionnaire.responses)
            }
            onChange={(id, value) =>
              update({
                ...answers,
                [id]: {
                  questionId: id,
                  value,
                  origin: "manual",
                  status: value.trim() ? "answered" : "unanswered",
                  sourceReference: "",
                  permission: "pending",
                  clarification: "",
                  updatedAt: ctx().at,
                  updatedBy: ctx().actor,
                },
              })
            }
            save={() => {
              set({
                ...k,
                questionnaire: { ...k.questionnaire, responses: answers },
                strategyDraft: k.strategyDraft && {
                  ...k.strategyDraft,
                  outdated: true,
                },
              });
              return true;
            }}
            close={() => {
              show(false);
            }}
          />
        )}
        <Link href="/v2/prueba-ficha">
          Consultar la prueba inicial de la ficha
        </Link>
      </AnalysisPanel>
    </main>
  );
}
