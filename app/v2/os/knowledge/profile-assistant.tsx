"use client";
import { useState } from "react";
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
import m from "./knowledge.module.css";

export function ProfileAssistant({
  client,
  save,
  dirty,
}: {
  client: OsClient;
  save: () => boolean;
  dirty: boolean;
}) {
  const { k, latest, mutate } = useKnowledge(client);
  const { data } = useModuleRecords(client.slug, "contenidos", ["piezas"]);
  const [ids, select] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState("");
  const sources = availableSources(client.slug, k, data.piezas ?? []);
  const enabled = sharedProfileAi();
  const size = sources
    .filter((s) => ids.includes(s.id))
    .reduce((n, s) => n + s.text.length, 0);
  const pending = k.proposals.filter((p) => p.status === "pending").length;
  async function generate() {
    if (!enabled || dirty || busy || !ids.length) return;
    setBusy(true);
    tell("");
    try {
      await ensureSharedSaved();
      const version = sharedRevisions();
      if (!version || latest().revision !== k.revision)
        throw Error("Revisá las últimas respuestas antes de continuar.");
      const response = await fetch(
        "/api/client-profile/" + client.slug + "/suggest",
        {
          method: "POST",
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
        }, k.revision)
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
  return (
    <>
      <section className={m.card} aria-label="Asistente de ficha">
        <h3>Preparar la ficha con IA</h3>
        <p>
          Elegí las respuestas, los textos de documentos y las piezas aprobadas
          que querés usar. Cada propuesta incluye una cita para que puedas
          verificarla antes de modificar el Discovery.
        </p>
        {dirty && (
          <button
            onClick={save}
            type="button"
            className={buttonClass("secondary", true)}
          >
            Guardar respuestas para usar en la ficha
          </button>
        )}
        {!sources.length && !dirty && (
          <p>
            Respondé el cuestionario o importá información desde el apartado
            anterior.
          </p>
        )}
        {sources.length > 0 && (
          <details>
            <summary>Fuentes disponibles · {sources.length}</summary>
            {sources.map((source) => (
              <div className={m.card} key={source.id}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!enabled || busy || dirty}
                    checked={ids.includes(source.id)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...ids, source.id]
                          : ids.filter((id) => id !== source.id),
                      )
                    }
                  />{" "}
                  {source.label} · {source.text.length} caracteres
                </label>
                <details>
                  <summary>Revisar texto</summary>
                  <p
                    style={{
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      maxHeight: 260,
                      overflowY: "auto",
                    }}
                  >
                    {source.text}
                  </p>
                </details>
              </div>
            ))}
          </details>
        )}
        {enabled ? (
          <p>
            Al generar, se enviará a Claude únicamente el texto seleccionado.
            Revisalo y excluí información privada. {size} de 32.000 caracteres.
          </p>
        ) : (
          <p>
            Claude está desactivado para las fichas en este entorno. Podés
            completar los campos y enviar las respuestas a revisión.
          </p>
        )}
        <button
          type="button"
          className={buttonClass("primary", true)}
          disabled={
            !enabled ||
            dirty ||
            busy ||
            !size ||
            size > 32000 ||
            ids.length > 12
          }
          onClick={generate}
        >
          {busy ? "Analizando fuentes…" : "Generar propuestas con Claude"}
        </button>
        {message && <p role="status">{message}</p>}
      </section>
      {k.proposals.length > 0 && (
        <details className={m.card} open={pending > 0}>
          <summary>Revisar propuestas · {pending} pendientes</summary>
          <ProposalsView client={client} />
        </details>
      )}
    </>
  );
}
