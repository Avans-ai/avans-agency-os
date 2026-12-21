"use client";
import { useState, useRef, useEffect } from "react";
import type { OsClient } from "../os-data";
import {
  ensureSharedSaved,
  sharedRevisions,
  sharedProfileAi,
} from "../shared-cache";
import { useModuleRecords } from "../modules/store";
import { buttonClass } from "../ui";
import {
  availableSources,
  stageSuggestions,
  type Suggestion,
} from "./profile-draft";
import { useKnowledge } from "./use-knowledge";
import { ProposalsView } from "./proposal-view";
import type { QuestionnaireResponse } from "./questionnaire";
import flow from "./profile-flow.module.css";
import { FileText, MessageSquareText, SquarePen, Sparkles } from "lucide-react";
import Link from "next/link";

export function ProfileAssistant({
  client,
  save,
  responses,
  sendForReview,
}: {
  responses: Record<string, QuestionnaireResponse>;
  sendForReview: () => void;
  client: OsClient;
  save: () => boolean;
}) {
  const { k, latest, mutate } = useKnowledge(client);
  const { data } = useModuleRecords(client.slug, "contenidos", ["piezas"]);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client.slug]);
  const [selected, select] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState("");
  const sources = availableSources(
    client.slug,
    { ...k, questionnaire: { ...k.questionnaire, responses } },
    data.piezas ?? [],
  );
  const ids = sources.filter((s) => selected.includes(s.id)).map((s) => s.id);
  const hasAnswers = sources.some((s) => s.id === "answers");
  const enabled = sharedProfileAi();
  const size = sources
    .filter((s) => ids.includes(s.id))
    .reduce((n, s) => n + s.text.length, 0);
  const pending = k.proposals.filter(
    (p) => p.status === "pending" && p.targetModule === "discovery",
  ).length;
  async function generate() {
    if (!enabled || busy || !ids.length || !save()) return;
    const controller = new AbortController();
    request.current = controller;
    const submitted = latest();
    setBusy(true);
    tell("");
    try {
      await ensureSharedSaved();
      if (controller.signal.aborted) return;
      const version = sharedRevisions();
      if (!version || latest().revision !== submitted.revision)
        throw Error("Revisá las últimas respuestas antes de continuar.");
      const response = await fetch(
        "/api/client-profile/" + client.slug + "/suggest",
        {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...version, ids }),
        },
      );
      const result = (await response.json()) as {
        suggestions?: Suggestion[];
        message?: string;
      };
      if (!response.ok || !result.suggestions)
        throw Error(result.message || "No se pudo preparar la ficha.");
      if (controller.signal.aborted) return;
      const current = sharedRevisions();
      if (
        !current ||
        current.profileRevision !== version.profileRevision ||
        current.revision !== version.revision
      )
        throw Error("La ficha o el contenido cambió. Revisá las fuentes.");
      const chosen = sources.filter((s) => ids.includes(s.id));
      let count = 0;
      if (
        !mutate((state, ctx) => {
          const next = stageSuggestions(
            state,
            result.suggestions!,
            chosen,
            ctx,
          );
          count = next.proposals.length - state.proposals.length;
          return next;
        }, submitted.revision)
      )
        throw Error(
          "No se guardaron las sugerencias. Revisá el estado de la cuenta.",
        );
      await ensureSharedSaved();
      tell(
        count
          ? count +
              " propuestas nuevas. Revisá cada cambio y su fuente antes de aprobar."
          : "No surgieron datos nuevos con evidencia suficiente.",
      );
    } catch (error) {
      tell(
        error instanceof Error ? error.message : "No pudimos generar la ficha.",
      );
    } finally {
      setBusy(false);
    }
  }
  const limited = size > 32000 || ids.length > 12;
  return (
    <>
      <section className={flow.card} aria-label="Fuentes de la ficha">
        <header className={flow.head}>
          <h3>Fuentes disponibles · {sources.length}</h3>
          {enabled && sources.length > 1 && (
            <button
              type="button"
              className={flow.link}
              disabled={busy}
              onClick={() =>
                select(
                  ids.length === sources.length ? [] : sources.map((s) => s.id),
                )
              }
            >
              {ids.length === sources.length
                ? "Desmarcar todas"
                : "Elegir todas"}
            </button>
          )}
        </header>
        {sources.length === 0 && (
          <p>
            Acá vas a ver las respuestas, los documentos con texto y las piezas
            aprobadas de esta cuenta.
          </p>
        )}
        {!!sources.length && (
          <div className={flow.list}>
            {sources.map((s) => {
              const Icon =
                s.id === "answers"
                  ? MessageSquareText
                  : s.id.startsWith("piece-")
                    ? SquarePen
                    : FileText;
              return (
                <div key={s.id} className={flow.row}>
                  {enabled && (
                    <input
                      type="checkbox"
                      aria-label={"Usar " + s.label}
                      disabled={busy}
                      checked={ids.includes(s.id)}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...ids, s.id]
                            : ids.filter((i) => i !== s.id),
                        )
                      }
                    />
                  )}
                  <Icon size={17} aria-hidden="true" />
                  <details>
                    <summary>{s.label}</summary>
                    <p className={flow.excerpt}>{s.text}</p>
                  </details>
                </div>
              );
            })}
          </div>
        )}
        {!sources.some((s) => s.id.startsWith("piece-")) && (
          <p>
            <Link
              className={flow.link}
              href={"/v2/clientes/" + client.slug + "/contenido"}
            >
              Abrir Contenidos
            </Link>{" "}
            para preparar o aprobar una pieza.
          </p>
        )}
        {enabled ? (
          <p>
            Claude recibe solo lo que marcás. Revisá el texto antes de enviarlo.{" "}
            {ids.length} de 12 fuentes · {size.toLocaleString("es-AR")} de
            32.000 caracteres.
          </p>
        ) : (
          <p>
            Claude está desactivado para esta cuenta. Podés revisar y aplicar
            las respuestas manualmente.
          </p>
        )}
        {limited && (
          <p role="alert">
            Reducí la selección a 12 fuentes y 32.000 caracteres en total.
          </p>
        )}
        <div className={flow.actions}>
          {enabled && (
            <button
              type="button"
              className={buttonClass("primary", true)}
              disabled={busy || !size || limited}
              onClick={generate}
            >
              <Sparkles size={16} />
              {busy ? "Preparando la ficha…" : "Generar ficha con Claude"}
            </button>
          )}
          {hasAnswers && (
            <button
              type="button"
              className={buttonClass(enabled ? "secondary" : "primary", true)}
              disabled={busy}
              onClick={sendForReview}
            >
              Enviar respuestas a revisión
            </button>
          )}
        </div>
        {message && <p role="status">{message}</p>}
      </section>
      {k.proposals.length > 0 && (
        <section className={flow.card} aria-label="Revisión de la ficha">
          <header className={flow.head}>
            <h3>
              {pending
                ? "Revisá la ficha · " +
                  pending +
                  " pendiente" +
                  (pending === 1 ? "" : "s")
                : "Revisión completada"}
            </h3>
            <Link
              className={flow.link}
              href={
                "/v2/clientes/" + client.slug + "?view=ficha&ficha=discovery"
              }
            >
              Ver Discovery
            </Link>
          </header>
          <ProposalsView client={client} compact />
        </section>
      )}
    </>
  );
}
