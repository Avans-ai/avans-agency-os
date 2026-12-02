"use client";

import Link from "next/link";
import { useState } from "react";
import type { OsClient, ServiceId } from "../os-data";
import { scopeForService } from "../director-data";
import { useLocalStorageState } from "../local-persistence";
import { useOsStore } from "../os-store";
import { resolveModules, useServiceModules } from "../service-modules";
import { useKnowledge } from "../knowledge/use-knowledge";
import { GENERAL_PLAN_ORDER, GENERAL_PLAN_SERVICE, planBlueprints, type Blueprint } from "../knowledge/blueprints";
import { newItem } from "../knowledge/benchmark";
import { validatePlanItem } from "../knowledge/plan";
import { savePlanItem, deletePlanItem } from "../knowledge/mutations";
import type { KnowledgeItem } from "../knowledge/types";
import { ItemDetails, ItemEditor } from "../knowledge/shared-ui";
import { Badge, buttonClass } from "../ui";
import { Panel, formatDateTime } from "./module-ui";
import d from "./design-workspace.module.css";
import m from "./modules.module.css";

const FIELDS = [
  ["procedures", "Procedimientos"], ["criteria", "Criterios de revisión"], ["restrictions", "Restricciones"],
  ["resources", "Recursos y accesos"], ["deliverables", "Entregables operativos"], ["indicators", "Indicadores de seguimiento"],
] as const;
type Guidelines = { values: Record<string, string>; history: { at: string; actor: string; text: string }[] };
const EMPTY: Guidelines = { values: {}, history: [] };

function valueText(value: unknown) {
  if (Array.isArray(value)) return value.join(" · ");
  if (value === null || value === undefined) return "";
  return String(value);
}

/** La estrategia general se consulta como marco común; el detalle se edita dentro de cada módulo. */
export function PlanReference({ client, serviceId }: { client: OsClient; serviceId: ServiceId }) {
  const { k, editable, mutate, context } = useKnowledge(client);
  const general = k.plan.modules[GENERAL_PLAN_SERVICE] || [];
  const ordered = GENERAL_PLAN_ORDER.flatMap((id) => general.filter((item) => item.section === id));
  const blueprints = serviceId === GENERAL_PLAN_SERVICE ? [] : planBlueprints.filter((bp) => bp.service === serviceId);
  const items = k.plan.modules[serviceId] || [];
  const [editor, setEditor] = useState<{ item: KnowledgeItem; bp: Blueprint; revision: number } | null>(null);

  function save(item: KnowledgeItem) {
    if (!editor) return ["No hay un formulario activo."];
    const errors = validatePlanItem(k, item, editor.bp, serviceId);
    if (errors.length) return errors;
    const ok = mutate((state, ctx) => savePlanItem(state, item, serviceId, [serviceId], ctx), editor.revision);
    return ok ? [] : ["No se pudo guardar. Revisá el aviso y volvé a intentar."];
  }

  return (
    <>
      <Panel title="Estrategia general de la cuenta" id="plan-general" description="Posicionamiento, objetivos, storytelling y ecosistema digital. Es el marco común que orienta a todos los servicios." actions={<Link className={buttonClass("ghost", true)} href={`/v2/clientes/${client.slug}?view=plan`}>Ver estrategia general</Link>}>
        <div className={d.plans}>
          {ordered.length ? ordered.map((item) => {
            const bp = planBlueprints.find((candidate) => candidate.id === item.section);
            const fields = (bp?.fields ?? []).filter((field) => valueText(item.values[field.key]));
            return <article className={d.plan} key={item.id}>
              <h3>{bp?.label || item.section}</h3>
              <Badge tone={item.status === "Validado" ? "cool" : item.status === "Requiere revisión" ? "error" : "stone"}>{item.status}{item.demo ? " · demo" : ""}</Badge>
              <dl>{fields.slice(0, 4).map((field) => <div key={field.key}><dt>{field.label}</dt><dd>{valueText(item.values[field.key])}</dd></div>)}</dl>
            </article>;
          }) : <p className={m.muted}>Todavía no hay una estrategia general cargada.</p>}
        </div>
      </Panel>

      {serviceId !== GENERAL_PLAN_SERVICE ? (
        <Panel title="Lineamientos de este módulo" id="plan-service" description="Criterios, decisiones y definiciones específicas del servicio. Se editan acá, junto a su operación.">
          <div className={m.root}>
            {blueprints.map((bp) => {
              const rows = items.filter((item) => item.section === bp.id);
              return <section className={m.block} key={bp.id}>
                <div className={m.blockHead}>
                  <div><h4>{bp.label}</h4>{bp.methodology ? <p className={m.small}>{bp.methodology}</p> : null}</div>
                  {editable ? <button className={buttonClass("secondary", true)} onClick={() => setEditor({ item: newItem(bp.id, context()), bp, revision: k.revision })}>+ Agregar</button> : null}
                </div>
                {rows.length ? rows.map((item) => <article className={m.card} key={item.id}>
                  <div className={m.actions}><Badge tone={item.status === "Validado" ? "cool" : item.status === "Requiere revisión" ? "error" : "stone"}>{item.status}{item.demo ? " · DEMO" : ""}</Badge></div>
                  <ItemDetails item={item} bp={bp} k={k} />
                  {editable ? <div className={m.actions}>
                    <button className={buttonClass("secondary", true)} onClick={() => setEditor({ item, bp, revision: k.revision })}>Editar</button>
                    <button className={buttonClass("ghost", true)} onClick={() => mutate((state, ctx) => deletePlanItem(state, item, serviceId, ctx))}>Quitar</button>
                  </div> : null}
                </article>) : <p className={m.empty}>Sin definiciones cargadas en este bloque.</p>}
              </section>;
            })}
          </div>
        </Panel>
      ) : null}
      {editor ? <ItemEditor item={editor.item} bp={editor.bp} k={k} onSave={save} onClose={() => setEditor(null)} plan /> : null}
    </>
  );
}

export function ServiceGuidelines({ client, serviceId, compact = false }: { client: OsClient; serviceId: ServiceId; compact?: boolean }) {
  const { servicesOf } = useOsStore();
  const service = useServiceModules(client);
  const config = resolveModules(client, service.stored, servicesOf(client.slug))[serviceId];
  const scope = scopeForService(client, serviceId);
  // Procedimientos guardados por la versión anterior: se conservan en modo lectura (no se editan aparte del Plan).
  const [saved] = useLocalStorageState<Guidelines>(`client:${client.slug}:service-guidelines:${serviceId}`, EMPTY);
  const defined = FIELDS.filter(([id]) => saved.values?.[id]);
  const links = <div className={d.guidelinesNav}>
    <Link className={buttonClass("ghost", true)} href={`/v2/clientes/${client.slug}?view=plan`}>Estrategia general</Link>
    <Link className={buttonClass("ghost", true)} href={`/v2/clientes/${client.slug}?view=ficha&ficha=discovery`}>Discovery del negocio</Link>
  </div>;
  if (compact) return <details className={d.context}><summary>Consultar lineamientos mientras trabajás</summary><p><strong>Alcance:</strong> {config?.scope || scope.summary}</p><p><strong>Responsable:</strong> {config?.leader || "Pendiente de asignación"}</p>{links}</details>;
  return <div className={m.stack}>
    <Panel title="Alcance del servicio" id="service-guidelines" description="Lo contratado para este servicio. Los criterios específicos se definen en los lineamientos de este módulo." actions={<Badge tone="stone">{config?.kind === "contracted" ? "Contratado" : "Demostración"}</Badge>}>
      <div className={d.plans}><article className={d.plan}><h3>Alcance</h3><p>{config?.scope || scope.summary}</p><p><strong>Responsable:</strong> {config?.leader || "Pendiente de asignación"}</p><p><strong>Entregables:</strong> {scope.deliverables.join(" · ")}</p></article></div>
    </Panel>
    <PlanReference client={client} serviceId={serviceId} />
    {defined.length ? (
      <Panel title="Notas operativas anteriores" id="service-procedures" description="Guardadas antes de que los lineamientos se leyeran del Plan. Se conservan sin cambios; para que rijan, cargalas en los lineamientos de este módulo.">
        <div className={m.panelBody}>{defined.map(([id, label]) => <div key={id}><strong>{label}</strong><p style={{ whiteSpace: "pre-wrap" }}>{saved.values[id]}</p></div>)}
          {saved.history?.length ? <details><summary>Historial</summary>{saved.history.map((entry, i) => <p key={i}>{entry.text} · {entry.actor} · {formatDateTime(entry.at)}</p>)}</details> : null}
        </div>
      </Panel>
    ) : null}
  </div>;
}
