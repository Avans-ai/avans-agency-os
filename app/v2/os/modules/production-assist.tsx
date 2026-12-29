"use client";
import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { buttonClass } from "../ui";
import {
  ensureSharedSaved,
  sharedRevisions,
  sharedProductionAi,
  sharedAttempts,
  updateSharedAttempts,
} from "../shared-cache";
import type { JobRequest } from "../../../../lib/content-workspace/production-ai";
import p from "./production.module.css";

type Result = { texto: string; inicio?: string; fin?: string; guion?: string };
type Props = {
  slug: string;
  id: string;
  task: JobRequest["task"];
  notes?: string;
  apply?: (result: Result) => void;
  disabled?: boolean;
};
const jobs = {
  topics: ["Proponer temas con IA", "Los temas, los ajustes y tu texto actual"],
  presentation: ["Preparar presentación con IA", "El calendario y la devolución del cliente"],
  note: [
    "Preparar mi parte con IA",
    "El borrador guardado, la nota y, para producción, el brief y el último ajuste",
  ],
  dates: ["Sugerir fechas con IA", "El borrador y la fecha de publicación"],
  brief: ["Preparar brief con IA", "El borrador y tus instrucciones"],
};
export function ProductionAssist({ slug, id, task, notes = "", apply, disabled }: Props) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [rules, setRules] = useState(true);
  const [error, setError] = useState(""),
    [result, setResult] = useState<Result | null>(null);
  const active = useRef<AbortController | null>(null);
  const [base, setBase] = useState("");
  const [label, source] = jobs[task];
  useEffect(() => () => active.current?.abort(), []);
  if (!sharedProductionAi(slug)) return <small>IA de esta etapa sin habilitar para la cuenta.</small>;
  async function generate() {
    if (active.current || busy || disabled || !sharedAttempts()) return;
    const ctrl = new AbortController();
    active.current = ctrl;
    setBusy(true);
    setError("");
    setBase(notes);
    try {
      await ensureSharedSaved();
      const version = sharedRevisions();
      if (!version || !sharedProductionAi(slug)) throw Error("Actualizá la vista.");
      const r = await fetch("/api/content-workspace/" + encodeURIComponent(slug) + "/assist", {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: version.revision, id, task, notes, guidelines: rules }),
      });
      const data = await r.json();
      updateSharedAttempts(slug, data.remaining);
      if (!r.ok) throw Error(data.message || "No se pudo generar.");
      if (JSON.stringify(version) !== JSON.stringify(sharedRevisions()) || !data.result?.texto)
        throw Error("Revisá la versión guardada antes de continuar.");
      setResult(data.result);
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : "No se pudo generar.");
    } finally {
      active.current = null;
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }
  const close = () => {
    setOpen(false);
    setError("");
    setResult(null);
  };
  return !open ? (
    <button
      type="button"
      disabled={disabled || !sharedAttempts()}
      className={buttonClass("secondary", true)}
      onClick={() => setOpen(true)}
    >
      <Sparkles size={15} />
      {sharedAttempts() ? label : "Sin cupo de IA"}
    </button>
  ) : (
    <section className={p.assist} aria-label={label}>
      <strong>{label}</strong>
      {!result ? (
        <>
          <small>
            {source} se envían a Claude. Usa 1 de {sharedAttempts()} pruebas disponibles. Sin archivos adjuntos.
          </small>
          <label className={p.inline}>
            <input
              type="checkbox"
              checked={rules}
              disabled={busy}
              onChange={(e) => setRules(e.target.checked)}
            />{" "}
            Incluir ejes y lineamientos
          </label>
        </>
      ) : (
        <>
          <small>Propuesta sin guardar. Revisá el contenido antes de avanzar.</small>
          <textarea
            aria-label="Propuesta de IA"
            rows={6}
            value={result.texto}
            maxLength={task === "note" ? 1500 : 5000}
            onChange={(e) => setResult({ ...result, texto: e.target.value })}
          />
          {result.inicio && (
            <strong>
              {result.inicio} → {result.fin}
            </strong>
          )}
          {result.guion && (
            <textarea
              aria-label="Guion sugerido"
              rows={4}
              value={result.guion}
              onChange={(e) => setResult({ ...result, guion: e.target.value })}
            />
          )}
          {base !== notes && <small>El texto cambió. Descartá la sugerencia para conservar tu edición.</small>}
        </>
      )}
      {error && <small role="alert">{error}</small>}
      <div className={p.row}>
        {!result ? (
          <button
            disabled={disabled || busy || !sharedAttempts()}
            className={buttonClass("primary", true)}
            type="button"
            onClick={generate}
          >
            {busy ? "Preparando…" : "Generar propuesta"}
          </button>
        ) : (
          apply && (
            <button
              type="button"
              disabled={disabled || base !== notes || !result.texto.trim()}
              className={buttonClass("primary", true)}
              onClick={() => {
                apply(result);
                close();
              }}
            >
              Usar propuesta
            </button>
          )
        )}
        <button className={buttonClass("ghost", true)} type="button" disabled={busy} onClick={close}>
          {result ? "Descartar" : "Cerrar"}
        </button>
      </div>
    </section>
  );
}
