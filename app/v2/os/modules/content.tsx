"use client";
import {agencyRole} from "../shared-cache";

/* Contenidos · secciones de la operación mensual.
 *   - ContentCalendarSection: Calendario (pantalla por defecto) con la ficha de cada contenido.
 *   - ContentIdeasSection: banco de ideas que se convierten en contenidos.
 *   - ContentResultsSection: resultados (informe de Contenidos) y aprendizajes de resultados.
 * Los nombres anteriores (PlansSection, AxesSection, IdeasSection, PiecesSection,
 * CalendarSection) siguen exportados como alias para no romper enlaces ni importaciones. */
import {sharedOpen} from "../shared-cache";
import {allowed} from "./production";
import type { OsClient } from "../os-data";
import { useOsStore } from "../os-store";
import { useReturnNavigation } from "../navigation/back";
import { serviceHref } from "../service-workspace-data";
import { ContentReportView } from "../reports/report-views";
import { useContentReport } from "../reports/use-report-data";
import { CollectionView } from "./collection-view";
import { collectionDef } from "./collections";
import { ContentCalendarSection } from "./content-calendar";
import { pieceHref } from "./content-calendar-state";
import { ContentPlanSection, IdeasBlock } from "./content-plan";
import { CONTENT_PLANNERS, useContentThumbs } from "./content-ui";
import type { ContentState } from "./content-workflow";
import { useModuleRecords } from "./store";
import m from "./modules.module.css";
import c from "./content.module.css";

const SERVICE = "contenidos" as const;
const learningsDef = collectionDef(SERVICE, "aprendizajes")!;

/** Secciones de la operación mensual de Contenidos: el calendario es la pantalla por defecto.
 * El plan de contenidos por período, el tablero por etapa y las validaciones separadas se
 * retiraron: los ejes viven en Lineamientos y la validación, en la ficha de cada contenido. */
export const CONTENT_OPERATION_SECTIONS = [
  { id: "calendario", label: "Planificación" },
  { id: "ideas", label: "Ideas" },
  { id: "resultados", label: "Resultados" },
] as const;
/** Secciones anteriores y a dónde llevan (conservando el resto de la query). */
export const CONTENT_LEGACY_SECTIONS: Record<string, { section?: "calendario" | "ideas"; area?: "lineamientos"; params?: Record<string, string> }> = {
  ejes: { area: "lineamientos", params: { tab: "estrategia" } },
  piezas: { section: "calendario", params: { vista: "lista" } },
  planes: { section: "calendario" },
  aprobaciones: { section: "calendario" },
};
/** `?seccion=planes&bloque=…` de enlaces anteriores: ideas → Ideas, ejes → Lineamientos. */
export function contentLegacyTarget(section: string | null, block: string | null) {
  if (section !== "planes") return section ? CONTENT_LEGACY_SECTIONS[section] : undefined;
  if (block === "ideas") return { section: "ideas" as const };
  if (block === "ejes") return CONTENT_LEGACY_SECTIONS.ejes;
  return CONTENT_LEGACY_SECTIONS.planes;
}

/** Banco de ideas de la cuenta: se convierten en contenidos con el alta simplificada. */
export function ContentIdeasSection({ client, editable }: { client: OsClient; editable: boolean }) {
  const { data } = useModuleRecords(client.slug, SERVICE, ["piezas", "ejes", "planes", "ideas"]);
  const { role } = useOsStore();
  const navigate = useReturnNavigation();
  const thumbs = useContentThumbs(client);
  const base = serviceHref(client.slug, SERVICE);
  return <div className={c.section}><section className={c.workPanel} aria-labelledby="content-ideas"><header className={c.workHead}><div><h2 id="content-ideas">Ideas</h2><p>Guardá la idea ahora. Elegí el canal y la fecha cuando la vayas a trabajar.</p></div></header>
    <IdeasBlock client={client} pieces={[]} refs={data} thumbs={thumbs} canPlan={editable && (sharedOpen()?allowed(agencyRole(role),"content"):CONTENT_PLANNERS.includes(role))} editable={editable} onOpenPiece={(record) => navigate(pieceHref(base, record.id, record.values.fecha))} />
  </section></div>;
}

export { ContentPlanSection, ContentCalendarSection };
type SectionProps = { client: OsClient; editable: boolean };
/** @deprecated Usar ContentPlanSection (sección `planes`). */
export const PlansSection = (props: SectionProps) => <ContentPlanSection {...props} />;
/** @deprecated Los ejes viven en Lineamientos › Estrategia. */
export const AxesSection = (props: SectionProps) => <ContentPlanSection {...props} defaultBlock="ejes" />;
/** @deprecated Usar ContentIdeasSection (sección `ideas`). */
export const IdeasSection = (props: SectionProps) => <ContentIdeasSection {...props} />;
/** @deprecated Usar ContentCalendarSection (sección `calendario`). */
export const CalendarSection = (props: SectionProps) => <ContentCalendarSection {...props} />;
/** @deprecated La lista de piezas es la vista «Lista» del calendario (`?seccion=calendario&vista=lista`). */
export const PiecesSection = (props: SectionProps) => <ContentCalendarSection {...props} defaultView="lista" />;

export function ContentResultsSection({ client, editable }: { client: OsClient; editable: boolean }) {
  const report = useContentReport(client);
  return <div className={m.stack}><ContentReportView report={report} clientSlug={client.slug} embedded /><CollectionView client={client} serviceId={SERVICE} def={learningsDef} editable={editable} /></div>;
}
export type { ContentState };
