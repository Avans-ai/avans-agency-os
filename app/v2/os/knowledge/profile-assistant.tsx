"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Files,
  Check,
  ArrowRight,
  FileText,
  ScanLine,
  Sparkles,
  NotebookPen,
} from "lucide-react";
import type { OsClient } from "../os-data";
import {
  ensureSharedSaved,
  sharedRevisions,
  sharedProfileAi,
  sharedAttempts,
} from "../shared-cache";
import { useModuleRecords } from "../modules/store";
import { OSSidePanel } from "../overlays";
import { buttonClass } from "../ui";
import { strategySources } from "./profile-draft";
import { useKnowledge } from "./use-knowledge";
import { IntakeView } from "./intake/intake-view";
import { ProposalsView } from "./proposal-view";
import type { QuestionnaireInstance } from "./questionnaire";
import { contentHash } from "./sources";
import {
  explicitAnswers,
  ingestLabeled,
  startStrategy,
  editStrategy,
  questions,
} from "./strategy";
import { incorporate } from "./strategy-publish";
import {
  StrategyDeck,
  Overview,
  AnswerGuide,
  AnalysisPanel,
} from "./strategy-view";
import s from "./strategy.module.css";

type Props = {
  client: OsClient;
  responses: QuestionnaireInstance["responses"];
  save: () => boolean;
  dirty: boolean;
  onChange: (id: string, text: string) => void;
  sendForReview: () => void;
  refresh: () => void;
};
export function ProfileAssistant({
  client,
  save,
  responses,
  sendForReview,
  dirty,
  onChange,
  refresh,
}: Props) {
  const { k, latest, mutate } = useKnowledge(client);
  const { data } = useModuleRecords(client.slug, "contenidos", ["piezas"]);
  const [panel, show] = useState<"questions" | "sources" | "confirm" | null>(
    null,
  );
  const [reading, read] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, tell] = useState("");
  const [selected, choose] = useState<string[]>([]);
  const [left, setLeft] = useState(sharedAttempts);
  const [advanced, more] = useState(false);
  const trigger = useRef<AbortController | null>(null);
  const enabled = sharedProfileAi();
  useEffect(() => () => trigger.current?.abort(), [client.slug]);
  useEffect(() => {
    if (!busy) return;
    const leave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const link = (e: MouseEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest("a,button[role=tab]")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", leave);
    document.addEventListener("click", link, true);
    return () => {
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("click", link, true);
    };
  }, [busy]);
  const sources = strategySources(
    client.slug,
    { ...k, questionnaire: { ...k.questionnaire, responses } },
    data.piezas ?? [],
  );
  const chosen = sources.filter((x) => selected.includes(x.id));
  const characters = chosen.reduce((n, x) => n + x.text.length, 0);
  const ready =
    enabled &&
    left > 0 &&
    chosen.length > 0 &&
    chosen.length <= 12 &&
    characters <= 32000;
  const conflicts = Array.from(explicitAnswers(sources).conflicts);
  const pending = k.proposals.filter(
    (p) => p.status === "pending" && p.targetModule === "discovery",
  ).length;
  function openSources() {
    if (!save()) return;
    choose([]);
    tell("");
    show("sources");
  }
  async function analyze() {
    if (!ready || busy || trigger.current || panel !== "confirm" || !save())
      return;
    const ctrl = new AbortController();
    trigger.current = ctrl;
    show(null);
    setBusy("Comprobando las fuentes…");
    tell("");
    const submitted = latest().revision;
    try {
      await ensureSharedSaved();
      if (ctrl.signal.aborted) return;
      const version = sharedRevisions();
      if (!version || latest().revision !== submitted)
        throw Error("La cuenta cambió. Revisá las fuentes de nuevo.");
      const fingerprint = await contentHash(JSON.stringify(chosen));
      setBusy("Claude está analizando la ficha y los tres informes…");
      const res = await fetch(
        "/api/client-profile/" + client.slug + "/suggest",
        {
          method: "POST",
          signal: ctrl.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...version,
            ids: chosen.map((x) => x.id),
            confirmed: true,
            fingerprint,
          }),
        },
      );
      const result = await res.json();
      if (ctrl.signal.aborted) return;
      if (Number.isInteger(result.attempts)) setLeft(result.attempts);
      if (!res.ok || !result.data)
        throw Error(
          result.message ||
            "No se pudo generar la estrategia. Verificá los permisos y la conexión.",
        );
      const current = sharedRevisions();
      if (
        !current ||
        current.profileRevision !== version.profileRevision ||
        current.revision !== version.revision
      )
        throw Error(
          "Cambió la cuenta durante el análisis. Conservamos los últimos datos guardados.",
        );
      setBusy("Verificando las citas y guardando los borradores…");
      if (
        !mutate(
          (state, ctx) =>
            startStrategy(state, result.data, chosen, ctx, client.name),
          submitted,
        )
      )
        throw Error(
          "La cuenta cambió o la respuesta no es válida. No se aplicó la propuesta.",
        );
      refresh();
      await ensureSharedSaved();
      tell(
        "Análisis listo. Revisá las respuestas y abrí cada informe para editarlo o incorporarlo al módulo.",
      );
      choose([]);
    } catch (e) {
      if (!ctrl.signal.aborted)
        tell(e instanceof Error ? e.message : "No se pudo analizar la ficha.");
    } finally {
      trigger.current = null;
      if (!ctrl.signal.aborted) setBusy("");
    }
  }
  const review = () => show("questions");
  return (
    <section className={s.stack} aria-label="Preparar ficha">
      <AnalysisPanel status={busy} busy={!!busy}>
        <div className={s.hero}>
          <div className={s.start}>
            <div>
              <span className={s.eyebrow}>
                <ScanLine size={16} />
                Ficha de {client.name}
              </span>
              <h3>
                {k.strategyDraft
                  ? "Actualizá la estrategia"
                  : "Empezá con tus documentos"}
              </h3>
              <p>
                {enabled
                  ? "Completá el cuestionario y prepará los tres informes con Claude."
                  : "Las respuestas con rótulos claros se completan al importar el texto."}
              </p>
            </div>
            <IntakeView
              client={client}
              quick
              beforeReview={save}
              onReading={read}
              onResponsesChanged={refresh}
            />
            <div className={s.tools}>
              {enabled && (
                <button
                  className={buttonClass("primary")}
                  type="button"
                  disabled={!left || reading || !sources.length}
                  onClick={openSources}
                >
                  <Sparkles size={17} />
                  {left ? "Analizar con Claude" : "Pruebas agotadas"}
                </button>
              )}
              {sources.length > 0 && (
                <button
                  className={s.plain}
                  type="button"
                  onClick={openSources}
                  disabled={reading}
                >
                  <Files size={16} />
                  Fuentes disponibles · {sources.length}
                </button>
              )}
              {!enabled && !sources.length && (
                <button type="button" className={s.plain} onClick={review}>
                  <NotebookPen size={17} />
                  Completar cuestionario
                </button>
              )}
            </div>
            {enabled && (
              <small>
                {left} de 4 análisis disponibles para ACA. Solo se envían los
                textos que elijas y confirmes.
              </small>
            )}
          </div>
          <Overview responses={responses} open={review} />
        </div>
        {message && (
          <div className={s.notice} role="status">
            {message}
          </div>
        )}
        {conflicts.length > 0 && (
          <p className={s.notice}>
            Hay datos distintos entre documentos. Revisá{" "}
            {conflicts
              .map((id) => questions.find((q) => q.id === id)?.label)
              .join(" · ")}
          </p>
        )}
        <StrategyDeck
          draft={k.strategyDraft}
          slug={client.slug}
          edit={(part, info) =>
            mutate((state, c) => editStrategy(state, part, info, c), k.revision)
          }
          apply={(part) =>
            mutate((state, c) => incorporate(state, part, c), k.revision)
          }
        />
        {Object.values(responses).some((r) => !!r.value) && (
          <div className={s.tools}>
            <button type="button" className={s.plain} onClick={sendForReview}>
              Enviar respuestas a revisión <ArrowRight size={15} />
            </button>
          </div>
        )}
        {k.proposals.length > 0 && (
          <section className={s.start} aria-label="Revisión de la ficha">
            <div className={s.heading}>
              <h3>
                {pending
                  ? pending + " propuestas para revisar"
                  : "Revisión completada"}
              </h3>
              <Link
                href={
                  "/v2/clientes/" + client.slug + "?view=ficha&ficha=discovery"
                }
              >
                Ver Discovery
              </Link>
            </div>
            <ProposalsView client={client} compact />
          </section>
        )}
        <details
          className={s.advanced}
          onToggle={(e) => more(e.currentTarget.open)}
        >
          <summary>Opciones avanzadas de importación</summary>
          {advanced && (
            <IntakeView
              client={client}
              beforeReview={save}
              onResponsesChanged={refresh}
            />
          )}
        </details>
        {!enabled && (
          <small>
            Claude está desactivado para esta cuenta o tu rol. Podés editar la
            información y trabajar en cada módulo.
          </small>
        )}
        {panel === "questions" && (
          <AnswerGuide
            responses={responses}
            dirty={dirty}
            onChange={onChange}
            save={save}
            close={() => {
              refresh();
              show(null);
            }}
            disabled={reading}
          />
        )}
        {(panel === "sources" || panel === "confirm") && (
          <OSSidePanel
            label="Fuentes de la ficha"
            heading={
              <h2>
                {panel === "confirm"
                  ? "Revisá el envío a Claude"
                  : enabled
                    ? "Elegí las fuentes"
                    : "Fuentes de la ficha"}
              </h2>
            }
            wide
            persistentFooter
            onClose={() => show(null)}
            footer={
              <div className={s.footer}>
                <button
                  type="button"
                  className={buttonClass("ghost")}
                  onClick={() => show(panel === "confirm" ? "sources" : null)}
                >
                  {panel === "confirm" ? "Volver" : "Cerrar"}
                </button>
                {enabled && (
                  <button
                    type="button"
                    disabled={!ready}
                    className={buttonClass("primary")}
                    onClick={
                      panel === "confirm" ? analyze : () => show("confirm")
                    }
                  >
                    {panel === "confirm"
                      ? "Enviar a Claude y generar"
                      : "Revisar selección"}
                    <ArrowRight size={16} />
                  </button>
                )}
              </div>
            }
          >
            <div className={s.stack}>
              {enabled && (
                <p>
                  {panel === "confirm"
                    ? "Se enviarán solo estos textos. No incluyas información personal ni credenciales. Se consume un análisis compartido de ACA."
                    : "Marcá los textos que querés usar. Las respuestas manuales tienen su propia selección."}
                </p>
              )}
              {enabled && panel === "confirm" && k.strategyDraft && (
                <p className={s.notice}>
                  Se reemplazarán los borradores de la ficha. Los documentos
                  incorporados a los módulos y las respuestas existentes se
                  conservan.
                </p>
              )}
              {enabled && (
                <p role="status">
                  {chosen.length} de 12 fuentes ·{" "}
                  {characters.toLocaleString("es-AR")} de 32.000 caracteres
                </p>
              )}
              {(panel === "confirm" ? chosen : sources).map((x) => (
                <div key={x.id} className={s.source}>
                  {enabled && panel === "sources" ? (
                    <input
                      type="checkbox"
                      checked={selected.includes(x.id)}
                      aria-label={"Usar " + x.label}
                      onChange={(e) =>
                        choose(
                          e.target.checked
                            ? [...selected, x.id]
                            : selected.filter((y) => y !== x.id),
                        )
                      }
                    />
                  ) : panel === "confirm" ? (
                    <Check size={16} />
                  ) : (
                    <FileText size={17} />
                  )}
                  <details open={panel === "confirm"}>
                    <summary>{x.label}</summary>
                    <p>{x.text}</p>
                  </details>
                </div>
              ))}
              {panel === "sources" &&
                sources.some((s) => s.id.startsWith("source-")) && (
                  <button
                    type="button"
                    className={s.plain}
                    onClick={() => {
                      if (mutate(ingestLabeled)) {
                        refresh();
                        show("questions");
                      }
                    }}
                  >
                    Buscar respuestas con rótulos sin usar IA
                  </button>
                )}
            </div>
          </OSSidePanel>
        )}
      </AnalysisPanel>
    </section>
  );
}
