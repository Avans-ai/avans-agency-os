"use client";
import { useState, type ReactNode } from "react";
import type { OsClient, ServiceId } from "../os-data";
import { buttonClass } from "../ui";
import { useKnowledge } from "./use-knowledge";
import { GENERAL_PLAN_SERVICE, planBlueprints, type Blueprint } from "./blueprints";
import { newItem } from "./benchmark";
import {
  visiblePlan,
  planCoverage,
  validatePlanItem,
  allocationErrors,
  sitemapTree,
} from "./plan";
import { discoveryAndFindingsToPlan } from "./proposals";
import { savePlanItem, deletePlanItem } from "./mutations";
import type { KnowledgeItem } from "./types";
import {
  History,
  ItemEditor,
  ItemDetails,
  LocalNotice,
  ReviewBanner,
} from "./shared-ui";
import m from "./knowledge.module.css";
import {
  DocumentSection,
  DocumentShell,
  SectionStateBadge,
  type SectionState,
} from "./document-shell";
export function PlanView({
  client,
  headerActions,
}: {
  client: OsClient;
  /** Document-level actions (e.g. Generar presentación). */
  headerActions?: ReactNode;
}) {
  const { k, editable, invalid, mutate, context } = useKnowledge(client);
  const active = [GENERAL_PLAN_SERVICE];
  const modules = visiblePlan(k, []);
  const [editor, setEditor] = useState<{
    item: KnowledgeItem;
    bp: Blueprint;
    service: ServiceId;
    revision: number;
  } | null>(null);
  const inputs = discoveryAndFindingsToPlan(k);
  function save(item: KnowledgeItem) {
    if (!editor) return ["Sin editor"];
    const errors = validatePlanItem(k, item, editor.bp, editor.service);
    if (errors.length) return errors;
    const ok = mutate(
      (s, c) => savePlanItem(s, item, editor.service, active, c),
      editor.revision,
    );
    return ok
      ? []
      : [
          "No se pudo guardar. Revisá el aviso; el formulario conserva tus cambios.",
        ];
  }
  function blockState(module: (typeof modules)[number], blockId: string): SectionState {
    const c = planCoverage(module.items, module.service).find((x) => x.id === blockId);
    if (!c || !c.loaded) return "empty";
    return c.complete ? "validated" : "pending-validation";
  }
  function moduleState(module: (typeof modules)[number]): SectionState | undefined {
    if (module.templatePending) return undefined;
    if (module.needsReview.length) return "review";
    const coverage = planCoverage(module.items, module.service);
    if (!coverage.some((c) => c.loaded)) return "empty";
    if (coverage.every((c) => c.complete)) return "validated";
    return coverage.some((c) => !c.loaded) ? "missing" : "pending-validation";
  }
  function decisions(module: (typeof modules)[number], bp: Blueprint) {
    const rows = module.items.filter((i) => i.section === bp.id);
    return rows.length ? (
      rows.map((item) => (
        <article className={m.card} key={item.id}>
          <span className={m.badge}>
            {item.status}
            {item.demo ? " · DEMO" : ""}
          </span>
          <ItemDetails item={item} bp={bp} k={k} />
          <p className={m.small}>
            Fundamentos:{" "}
            {item.discoveryRefs
              .map(
                (id) =>
                  inputs.discovery.find((d) => d.record.id === id)?.record.id ||
                  id,
              )
              .join(" · ") || "Discovery pendiente"}{" "}
            ·{" "}
            {item.findingIds
              .map((id) =>
                String(
                  k.benchmark.findings.find((f) => f.id === id)?.values
                    .statement || id,
                ),
              )
              .join(" · ") || "Benchmark pendiente"}
          </p>
          {editable ? (
            <div className={m.actions}>
              <button
                className={buttonClass("secondary", true)}
                onClick={() =>
                  setEditor({ item, bp, service: module.service, revision: k.revision })
                }
              >
                Editar
              </button>
              <button
                className={buttonClass("ghost", true)}
                onClick={() =>
                  mutate((s, c) => deletePlanItem(s, item, module.service, c))
                }
              >
                Quitar
              </button>
            </div>
          ) : null}
        </article>
      ))
    ) : (
      <p className={m.empty}>
        Sin decisiones cargadas. No se completa con información inventada: cada
        decisión se apoya en Discovery y Benchmark.
      </p>
    );
  }
  const generalItems = k.plan.modules[GENERAL_PLAN_SERVICE] ?? [];
  const generalBlocks = planBlueprints.filter((blueprint) => blueprint.service === GENERAL_PLAN_SERVICE);
  const completedBlocks = new Set(generalItems.map((item) => item.section)).size;
  const validatedItems = generalItems.filter((item) => item.status === "Validado").length;
  const pendingReviews = k.reviews.filter((review) => !review.resolvedAt && review.entityType === "marketing-plan" && (review.entityId === GENERAL_PLAN_SERVICE || review.entityId === "all")).length;
  const index = [{ id: "plan-lineamientos-generales", label: "Estrategia general" }];
  return (
    <div className={m.root}>
      <DocumentShell
        label="Plan de Marketing"
        sections={index.length ? index : [{ id: "plan-vacio", label: "Plan" }]}
        header={
          <header className={m.docHead}>
            <div className={m.head}>
              <div>
                <p className={m.eyebrowDoc}>03 · Estrategia de la empresa</p>
                <h2>Plan de marketing</h2>
                <p>
                  Estrategia general de {client.name}: posicionamiento, objetivos,
                  storytelling y ecosistema digital. Los lineamientos específicos
                  se trabajan dentro de cada módulo.
                </p>
              </div>
              <div className={m.actions}>
                {headerActions}
                              </div>
            </div>
            <p className={m.small}>
              Fundamentos validados disponibles: {inputs.discovery.length} hallazgos del Discovery y {inputs.findings.length} conclusiones del Benchmark.
            </p>
            <div className={m.metrics}>
              <div><strong>{completedBlocks}/{generalBlocks.length}</strong><span>Bloques con información</span></div>
              <div><strong>{generalItems.length}</strong><span>Decisiones registradas</span></div>
              <div><strong>{validatedItems}</strong><span>Decisiones validadas</span></div>
              <div><strong>{pendingReviews}</strong><span>Revisiones pendientes</span></div>
            </div>
            <LocalNotice invalid={invalid} />
          </header>
        }
      >
        {modules.map((module) => (
            <DocumentSection
              key="general"
              id="plan-lineamientos-generales"
              number="Estrategia de la empresa"
              title="Estrategia general de la cuenta"
              hint="Posicionamiento, storytelling, objetivos y ecosistema digital. Es la referencia común que orienta a todos los servicios."
              state={moduleState(module)}
            >
              <ReviewBanner client={client} type="marketing-plan" id={module.service} />
              {module.templatePending ? (
                <section className={m.block}>
                  <p>Plantilla estratégica pendiente de definición</p>
                  <p className={m.small}>
                    El módulo operativo del servicio sigue disponible desde la
                    navegación del cliente.
                  </p>
                </section>
              ) : (
                <>
                  {module.service === "publicidad-digital" &&
                  allocationErrors(module.items).length ? (
                    <div role="status" className={m.notice}>
                      {allocationErrors(module.items).map((e) => (
                        <p key={e}>{e}</p>
                      ))}
                      Los borradores pueden guardarse; la validación requiere
                      distribuciones completas.
                    </div>
                  ) : null}
                  {module.blueprints.map((bp) => (
                    <div className={m.block} key={bp.id}>
                      <div className={m.blockHead}>
                        <h4>{bp.label}</h4>
                        <div className={m.actions}>
                          <SectionStateBadge state={blockState(module, bp.id)} />
                          {editable ? (
                            <button
                              className={buttonClass("secondary", true)}
                              onClick={() =>
                                setEditor({
                                  item: newItem(bp.id, context()),
                                  bp,
                                  service: module.service,
                                  revision: k.revision,
                                })
                              }
                            >
                              + Agregar
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {bp.methodology ? (
                        <p className={m.small}>
                          <strong>Metodología</strong> · {bp.methodology}
                        </p>
                      ) : null}
                      {bp.id === "sitemap" &&
                      module.items.some((x) => x.section === "sitemap") ? (
                        <ul className={m.tree}>
                          {sitemapTree(module.items).map(({ item, depth }) => (
                            <li
                              key={item.id}
                              style={{ marginLeft: Math.min(depth, 8) * 16 }}
                            >
                              {String(item.values.name || "Página sin nombre")} ·{" "}
                              {String(item.values.type || "")}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {decisions(module, bp)}
                    </div>
                  ))}
                </>
              )}
            </DocumentSection>
          );
        })}
      </DocumentShell>
      <History k={k} type="marketing-plan" />
      {editor ? (
        <ItemEditor
          item={editor.item}
          bp={editor.bp}
          k={k}
          onSave={save}
          onClose={() => setEditor(null)}
          plan
        />
      ) : null}
    </div>
  );
}
