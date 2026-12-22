"use client";
import {AxisStudio} from "./axis-studio";
import {sharedOpen,axisExample,sharedAxisAi} from "../shared-cache";
import { PlanEditorialSettings } from "../modules/content-guidelines";
import {serviceLabel} from "../os-data";
import {useOsStore} from "../os-store";
import { useState, type ReactNode } from "react";
import type { OsClient, ServiceId } from "../os-data";
import { ContextHelp } from "../ui";
import { useKnowledge } from "./use-knowledge";
import { GENERAL_PLAN_SERVICE, planBlueprints, type Blueprint } from "./blueprints";
import { newItem } from "./benchmark";
import {
  visiblePlan,
  planCoverage,
  validatePlanItem,
  allocationErrors,
} from "./plan";
import { discoveryAndFindingsToPlan } from "./proposals";
import { savePlanItem, deletePlanItem } from "./mutations";
import type { KnowledgeItem } from "./types";
import {
  History,
  ItemEditor,
  LocalNotice,
  ReviewBanner,
} from "./shared-ui";
import m from "./knowledge.module.css";
import {PlanCards, StrategyProgress} from "./plan-cards";
import {
  DocumentSection,
  DocumentShell,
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
  const {servicesOf}=useOsStore();
  const active = servicesOf(client.slug).filter(id=>sharedOpen()||id==="contenidos"||id===GENERAL_PLAN_SERVICE);
  const modules = visiblePlan(k, active);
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
  function moduleState(module: (typeof modules)[number]): SectionState | undefined {
    if (module.templatePending) return undefined;
    if (module.needsReview.length) return "review";
    const coverage = planCoverage(module.items, module.service);
    if (!coverage.some((c) => c.loaded)) return "empty";
    if (coverage.every((c) => c.complete)) return "validated";
    return coverage.some((c) => !c.loaded) ? "missing" : "pending-validation";
  }
  function cards(module:(typeof modules)[number], sections?:string[]){
    return <PlanCards chapter={{...module,items:module.items.filter(item=>!item.axisRefs)}} k={k} sections={sections}
      onEdit={editable&&!axisExample(client.slug)?(bp,item)=>setEditor({
        item:item??newItem(bp.id,context()),bp,service:module.service,revision:k.revision,
      }):undefined}
      onRemove={editable&&!axisExample(client.slug)?item=>mutate((state,ctx)=>deletePlanItem(state,item,module.service,ctx)):undefined}
    />;
  }
  const hasStudio=axisExample(client.slug)||sharedAxisAi(client.slug)||k.plan.modules.contenidos?.some(x=>x.axisRefs);
  const studio=hasStudio?<AxisStudio key={client.slug} k={k} mutate={mutate} editable={editable}/>:null;
  const generalItems = k.plan.modules[GENERAL_PLAN_SERVICE] ?? [];
  const generalBlocks = planBlueprints.filter((blueprint) => blueprint.service === GENERAL_PLAN_SERVICE);
  const completedBlocks = new Set(generalItems.map((item) => item.section)).size;
  const validatedItems = generalItems.filter((item) => item.status === "Validado").length;
  const pendingReviews = k.reviews.filter((review) => !review.resolvedAt && review.entityType === "marketing-plan" && (review.entityId === GENERAL_PLAN_SERVICE || review.entityId === "all")).length;
  const index = modules.map(m=>m.general?{id:"plan-lineamientos-generales",label:"Estrategia general"}:{id:"plan-"+m.service,label:serviceLabel(m.service)});
  return (
    <div className={m.root}>
      <DocumentShell
        label="Plan de Marketing"
        sections={index.length ? index : [{ id: "plan-vacio", label: "Plan" }]}
        header={
          <header className={m.docHead}>
            <div className={m.head}>
              <div>
                <h2>Plan de marketing</h2>
              </div>
              <div className={m.actions}>
                {headerActions}
              </div>
            </div>
            <ContextHelp label="Avance y fundamentos del plan">
              <p className={m.small}>
                Fundamentos validados disponibles: {inputs.discovery.length} hallazgos del Discovery y {inputs.findings.length} conclusiones del Benchmark.
              </p>
              <div className={m.metrics}>
                <div><strong>{completedBlocks}/{generalBlocks.length}</strong><span>Bloques con información</span></div>
                <div><strong>{generalItems.length}</strong><span>Decisiones registradas</span></div>
                <div><strong>{validatedItems}</strong><span>Decisiones validadas</span></div>
                <div><strong>{pendingReviews}</strong><span>Revisiones pendientes</span></div>
              </div>
            </ContextHelp>
            <LocalNotice invalid={invalid} />
          </header>
        }
      >
        {modules.map((module) => (
            <DocumentSection
              key={module.service}
              id={module.general?"plan-lineamientos-generales":"plan-"+module.service}
              number={module.general?"Estrategia de la empresa":"Servicio contratado"}
              title={module.general?"Estrategia general de la cuenta":module.service==="contenidos"?"Lineamientos de Contenidos":serviceLabel(module.service)}
              actions={module.general?<StrategyProgress chapter={module}/>:undefined}
              state={module.general||module.service==="contenidos"?undefined:moduleState(module)}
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
                  {module.service==="contenidos" ? (
                    <PlanEditorialSettings client={client} decisions={{
                      resumen:studio,
                      estrategia:<>{studio}{!axisExample(client.slug)&&cards(module,["contentAxes"])}</>,
                      verbal:cards(module,["contentRules"]),
                      aprendizajes:cards(module,["contentKpis"]),
                    }} />
                  ) : cards(module)}
                </>
              )}
            </DocumentSection>
        ))}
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
