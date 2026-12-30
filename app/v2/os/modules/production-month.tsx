"use client";
import { agencyRole } from "../shared-cache";

import { useState } from "react";
import { CalendarCheck, UsersRound, Check, ArrowRight } from "lucide-react";
import { useOsStore } from "../os-store";
import { useUnsavedChanges } from "../navigation/back";
import { readLocalJson, writeLocalJson } from "../local-persistence";
import { previewActor } from "../preview-roles";
import { buttonClass } from "../ui";
import { moduleKey } from "./store";
import { monthLabel } from "./content-ui";
import { changeMonth, teamRoles, allowed, type MonthAction } from "./production";
import { ProductionTeam } from "./production-team";
import { ProductionAssist } from "./production-assist";
import type { ModuleRecord } from "./types";
import p from "./production.module.css";

export function ProductionMonth({
  slug,
  month,
  item,
  editable,
  pieces,
  openPiece,
}: {
  slug: string;
  month: string;
  item?: ModuleRecord;
  editable: boolean;
  pieces: ModuleRecord[];
  openPiece: (row: ModuleRecord) => void;
}) {
  const { role: base, notify } = useOsStore(),
    role = agencyRole(base),
    v = item?.values;
  const pm = editable && allowed(role, "pm"),
    cm = editable && allowed(role, "content");
  const [due, setDue] = useState(v?.vence || ""),
    [topics, setTopics] = useState(v?.temas || "");
  const [changes, setChanges] = useState(false),
    [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const ready = v?.estado === "Listo para presentar",
    approved = v?.estado === "Aprobado";
  const current = approved ? 3 : ready ? 2 : item ? 1 : 0;
  const [expanded, setExpanded] = useState(!approved);
  const dueChanged = !!item && due !== v?.vence;
  useUnsavedChanges("month-plan", topics !== (v?.temas || "") || due !== (v?.vence || "") || !!feedback);
  function commit(action: MonthAction) {
    try {
      const key = moduleKey(slug, "contenidos", "calendarios");
      const rows = readLocalJson<ModuleRecord[]>(key, []);
      const old = rows.find((r) => r.values.mes === month);
      if (old?.updatedAt !== item?.updatedAt) throw Error("El mes cambió. Actualizá la página.");
      const record = changeMonth(
        old,
        { action, month, due, topics, feedback },
        slug,
        role,
        previewActor(role),
        new Date().toISOString(),
      );
      if (!writeLocalJson(key, [record, ...rows.filter((r) => r.id !== record.id)]))
        throw Error("Esperá la sincronización y volvé a probar.");
      setError("");
      notify(record.history[0].text, "success");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    }
  }
  const missing = pieces.filter(
    (x) => !x.values.inicioMaximo && !["Programado", "Publicada"].includes(x.values.estado),
  );
  return (
    <section className={p.month} aria-label="Calendario del mes">
      <div className={p.head}>
        <div className={p.row}>
          <span className={p.symbol}>
            <CalendarCheck size={19} />
          </span>
          <div>
            <h3>Calendario de {monthLabel(month)}</h3>
            <small>
              {v
                ? "Vence el " + v.vence.split("-").reverse().join("/")
                : "El PM abre el mes y define el vencimiento."}
            </small>
          </div>
        </div>
        <div className={p.row}>
          <span className={p.pill} data-ok={approved}>
            {v?.estado || "Sin iniciar"}
          </span>
          {item && (
            <button
              type="button"
              className={buttonClass("secondary", true)}
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
            >
              {expanded ? "Contraer" : "Ver temas"}
            </button>
          )}
        </div>
      </div>
      <ol className={p.progress}>
        {["Ejes temáticos", "Listo para presentar", "Aprobado"].map((x, i) => (
          <li data-lit={current > i} key={x}>
            {current > i + 1 || approved ? <Check size={14} /> : <b>{i + 1}</b>}
            {x}
          </li>
        ))}
      </ol>
      {expanded && (
        <>
          {pm && !approved && (
            <div className={p.row}>
              <label className={p.field}>
                Vencimiento del calendario
                <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              </label>
              <button
                className={buttonClass(item ? "secondary" : "primary", true)}
                type="button"
                disabled={!due || (!!item && !dueChanged) || topics !== (v?.temas || "") || !!feedback}
                onClick={() => commit(item ? "due" : "create")}
              >
                {item ? "Actualizar vencimiento" : "Crear calendario"}
              </button>
            </div>
          )}
          {v?.estado === "Ajustes" && (
            <p className={p.warning}>Cambios pedidos por el cliente · {v.devolucion}</p>
          )}
          {item && !ready && !approved && cm ? (
            <div className={p.group}>
              <label className={p.field}>
                Temas y descripción para el cliente
                <textarea
                  rows={4}
                  maxLength={8000}
                  placeholder="Ej. Antes de salir a la ruta — Tres chequeos para preparar el auto."
                  value={topics}
                  onChange={(e) => setTopics(e.target.value)}
                />
              </label>
              <div className={p.row}>
                <button
                  type="button"
                  className={buttonClass("primary", true)}
                  disabled={dueChanged || !topics.trim()}
                  onClick={() => commit("present")}
                >
                  Listo para presentar <ArrowRight size={14} />
                </button>
                <button
                  type="button"
                  className={buttonClass("secondary", true)}
                  disabled={dueChanged || topics === v?.temas}
                  onClick={() => commit("save")}
                >
                  Guardar temas
                </button>
                <ProductionAssist
                  slug={slug}
                  id={item.id}
                  task="topics"
                  notes={topics}
                  apply={(r) => setTopics(r.texto)}
                />
              </div>
            </div>
          ) : item ? (
            <div className={p.group}>
              <strong>Temas del mes</strong>
              <p className={p.copy}>{v?.temas || "El CM está preparando la propuesta."}</p>
            </div>
          ) : null}
          {ready && item && (
            <div className={p.group}>
              <p>El PM y el CM presentan el calendario. El CM registra la respuesta del cliente.</p>
              <div className={p.row}>
                {pm && <ProductionAssist slug={slug} id={item.id} task="presentation" />}
                {cm && !changes && (
                  <>
                    <button
                      type="button"
                      className={buttonClass("primary", true)}
                      disabled={dueChanged}
                      onClick={() => commit("approve")}
                    >
                      Cliente aprobó el mes
                    </button>
                    <button
                      type="button"
                      className={buttonClass("secondary", true)}
                      onClick={() => setChanges(true)}
                    >
                      Cliente pidió ajustes
                    </button>
                  </>
                )}
              </div>
              {cm && changes && (
                <>
                  <label className={p.field}>
                    Ajustes del cliente
                    <textarea
                      rows={2}
                      value={feedback}
                      maxLength={1500}
                      onChange={(e) => setFeedback(e.target.value)}
                    />
                  </label>
                  <div className={p.row}>
                    <button
                      className={buttonClass("primary", true)}
                      type="button"
                      disabled={dueChanged || !feedback.trim()}
                      onClick={() => commit("adjust")}
                    >
                      Volver a temas
                    </button>
                    <button
                      className={buttonClass("ghost", true)}
                      onClick={() => {
                        setFeedback("");
                        setChanges(false);
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          {item && (
            <details>
              <summary>Historial del calendario</summary>
              {item.history.map((h, i) => (
                <p className={p.event} key={i}>
                  {h.text} · {h.user} · {new Date(h.at).toLocaleDateString("es-AR")}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      {error && (
        <p className={p.warning} role="alert">
          {error}
        </p>
      )}
      {approved ? (
        <div className={p.row}>
          <strong>
            {pieces.length} {pieces.length === 1 ? "pieza" : "piezas"}
          </strong>
          {!pieces.length && <span>El CM ya puede crear contenidos por fecha.</span>}
          {pm && missing.length > 0 && (
            <button
              type="button"
              className={buttonClass("secondary", true)}
              onClick={() => openPiece(missing[0])}
            >
              Cargar plazos pendientes ({missing.length}) <ArrowRight size={14} />
            </button>
          )}
        </div>
      ) : (
        <small>El CM puede crear piezas cuando el cliente aprueba el mes.</small>
      )}
      <details className={p.people}>
        <summary>
          <UsersRound size={15} /> Roles y permisos
        </summary>
        <div className={p.roles}>
          {Object.entries(teamRoles).map(([id, roleInfo]) => (
            <article key={id}>
              <strong>
                {roleInfo.label}
                {role === id ? " · Tu rol" : ""}
              </strong>
              <p>{roleInfo.work}</p>
            </article>
          ))}
        </div>
        <small>
          Se respetan los accesos de la cuenta. Administración puede cubrir las etapas internas. La IA propone,
          cada responsable controla y confirma.
        </small>
        <ProductionTeam slug={slug} />
      </details>
    </section>
  );
}
