"use client";
import { useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronLeft,
  FileText,
  MessageSquareText,
  RotateCcw,
  Sparkles,
  SquarePen,
  X,
} from "lucide-react";
import { targets, type Suggestion } from "../os/knowledge/profile-draft";
import { buttonClass } from "../os/ui";
import flow from "../os/knowledge/profile-flow.module.css";
import s from "./trial.module.css";

type Result =
  | { state: "new" | "running" | "off" | "failed" }
  | { state: "ready"; suggestions: Suggestion[] };
type Material = { id: string; kind: string; name: string; body: string };
const names: Record<string, string> = {
  "companyProfile.activity": "Actividad",
  "companyProfile.definition": "Descripción",
  "companyProfile.tagline": "Frase de marca",
  "companyProfile.coverage": "Cobertura",
};
const label = (id: string) =>
  names[id] ||
  targets.find((t) => t.id === id)?.label.split(",")[0] ||
  "Información comercial";
export function Trial({
  initial,
  materials,
}: {
  initial: Result;
  materials: Material[];
}) {
  const [result, set] = useState(initial);
  const [decisions, review] = useState<Record<number, boolean>>({});
  const [busy, wait] = useState(false);
  async function generate() {
    if (busy || result.state !== "new") return;
    wait(true);
    try {
      const res = await fetch("/api/client-profile/example", {
        method: "POST",
        cache: "no-store",
      });
      const response = await res.json();
      set(response.state ? response : { state: "failed" });
    } catch {
      set({ state: "failed" });
    } finally {
      wait(false);
    }
  }
  const suggestions = result.state === "ready" ? result.suggestions : [];
  const accepted = suggestions.filter((_, i) => decisions[i] === true);
  const pending = suggestions.length - Object.keys(decisions).length;
  return (
    <main className={s.page}>
      <Link href="/v2/clientes" className={s.back}>
        <ChevronLeft size={16} />
        Volver a Clientes
      </Link>
      <div>
        <div className={s.tag}>Cliente ficticio</div>
        <h1>Taller Nube</h1>
        <p>
          Probá cómo se arma una ficha con Claude. Las decisiones de este
          ejercicio se reinician al recargar y no afectan a ningún cliente.
        </p>
      </div>
      <section aria-label="Las tres fuentes" className={s.materials}>
        {materials.map(({ id, kind, name, body }, i) => {
          const Icon = [FileText, SquarePen, MessageSquareText][i];
          return (
            <article key={id}>
              <div>
                <Icon size={18} />
                {kind}
              </div>
              <h2>{name}</h2>
              <p>{body}</p>
            </article>
          );
        })}
      </section>
      {result.state === "new" && (
        <section className={flow.card}>
          <h2>Preparar la ficha</h2>
          <p>
            Se envían a Claude solo estos tres textos ficticios. La primera
            consulta usa el saldo de prueba. Después se reutiliza el resultado.
          </p>
          <div className={flow.actions}>
            <button
              type="button"
              disabled={busy}
              onClick={generate}
              className={buttonClass("primary")}
            >
              <Sparkles size={17} />
              {busy
                ? "Analizando las tres fuentes…"
                : "Generar ficha con Claude"}
            </button>
          </div>
        </section>
      )}
      {result.state === "off" && (
        <p role="status">
          Claude aún no está disponible en este entorno. El ejercicio requiere
          el modelo de prueba configurado en el servidor.
        </p>
      )}
      {result.state === "failed" && (
        <p role="alert">
          No pudimos recuperar una ficha verificada. Recargá para consultar el
          estado sin repetir el consumo.
        </p>
      )}
      {result.state === "running" && (
        <p role="status">
          Ya hay una consulta en curso. Actualizá en unos segundos para ver el
          resultado.
        </p>
      )}
      {result.state === "ready" && (
        <div className={s.results}>
          <section className={flow.card} aria-label="Sugerencias de Claude">
            <header className={flow.head}>
              <h2>Propuestas de Claude</h2>
              <span>{pending} por revisar</span>
            </header>
            {suggestions.map((item, i) => (
              <article className={flow.proposal} key={i}>
                <h4>{label(item.target)}</h4>
                <strong>{item.value}</strong>
                {item.description && <p>{item.description}</p>}
                <blockquote>
                  {item.quote}
                  <cite>
                    {materials.find((m) => m.id === item.source)?.kind}
                  </cite>
                </blockquote>
                {decisions[i] === undefined ? (
                  <div className={flow.actions}>
                    <button
                      type="button"
                      className={buttonClass("primary", true)}
                      onClick={() => review({ ...decisions, [i]: true })}
                    >
                      <Check size={15} />
                      Aprobar
                    </button>
                    <button
                      type="button"
                      className={buttonClass("secondary", true)}
                      onClick={() => review({ ...decisions, [i]: false })}
                    >
                      <X size={15} />
                      Descartar
                    </button>
                  </div>
                ) : (
                  <div className={flow.actions}>
                    <span>{decisions[i] ? "Aprobada" : "Descartada"}</span>
                    <button
                      className={flow.link}
                      onClick={() => {
                        const next = { ...decisions };
                        delete next[i];
                        review(next);
                      }}
                    >
                      Deshacer
                    </button>
                  </div>
                )}
              </article>
            ))}
          </section>
          <aside className={flow.card} aria-live="polite">
            <h2>Ficha de Taller Nube</h2>
            {accepted.length === 0 ? (
              <p>
                Aprobá una propuesta para incorporarla a la ficha de prueba.
              </p>
            ) : (
              <dl>
                {accepted.map((v, i) => (
                  <div key={i}>
                    <dt>{label(v.target)}</dt>
                    <dd>
                      {v.value}
                      {v.description && <p>{v.description}</p>}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <button
              disabled={pending === suggestions.length}
              type="button"
              className={flow.link}
              onClick={() => review({})}
            >
              <RotateCcw size={14} />
              Reiniciar revisión
            </button>
            <p>Revisar de nuevo no consume saldo.</p>
          </aside>
        </div>
      )}
    </main>
  );
}
