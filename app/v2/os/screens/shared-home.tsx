"use client";
import { ContentHealthPanel } from "../modules/content-health-panel";
import { serviceLabel } from "../os-data";
import { serviceHref } from "../service-workspace-data";
import { useServiceModules } from "../service-modules";
import { AddServiceModuleButton } from "./service-modules-dialog";
import Link from "next/link";
import { ArrowUpRight, Files, Compass, BookOpen, CalendarDays } from "lucide-react";
import { useOsStore } from "../os-store";
import { useModuleRecords } from "../modules/store";
import { useKnowledge } from "../knowledge/use-knowledge";
import { questionnaireProgress } from "../knowledge/questionnaire";
import { contentState } from "../modules/content-workflow";
import { sharedManager } from "../shared-cache";
import type { OsClient } from "../os-data";
import { OSKpiTile, OSEmptyState } from "../ui";
import s from "../os.module.css";
import d from "./director-update.module.css";
export function SharedHome({ client }: { client: OsClient }) {
  const { tasks, servicesOf } = useOsStore();
  const activeIds = servicesOf(client.slug);
  const { stored } = useServiceModules(client);
  const content = activeIds.includes("contenidos");
  const { k, d: discovery } = useKnowledge(client);
  const { data } = useModuleRecords(client.slug, "contenidos", ["piezas"]);
  const pieces = data.piezas ?? [];
  const pending = tasks
    .filter(
      (t) =>
        t.clientSlug === client.slug &&
        activeIds.includes(t.serviceId ?? "contenidos") &&
        t.status !== "Hecho",
    )
    .sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const root = "/v2/clientes/" + client.slug;
  const q = questionnaireProgress(k.questionnaire);
  const manager = sharedManager(client.slug);
  const reviews = k.proposals.filter((p) => p.status === "pending").length;
  const active = pieces.filter((p) => contentState(p) !== "Publicada");
  return (
    <div className={s.page}>
      <section
        className={s.kpis + " " + d.personalSummary}
        aria-label="Resumen de la cuenta"
      >
        <OSKpiTile
          scope="Operación"
          label="tareas abiertas"
          value={pending.length}
          detail={pending.filter((t) => t.blocked).length + " bloqueadas"}
          href={root + "/tareas"}
        />
        {content && (
          <OSKpiTile
            scope="Contenidos"
            label="piezas en curso"
            value={active.length}
            detail={pieces.length + " piezas en total"}
            href={root + "/contenido"}
          />
        )}
        {manager && (
          <OSKpiTile
            scope="Ficha del cliente"
            label="respuestas"
            value={q.answered + "/" + q.total}
            detail={reviews + " cambios para aprobar"}
            href={root + "?view=ficha"}
          />
        )}
      </section>
      {content && <ContentHealthPanel slug={client.slug}/>}
      {manager && (
        <section
          className={s.surface + " " + d.homePanel}
          aria-label="Servicios contratados"
        >
          <div className={s.cardHead + " " + d.serviceHeading}>
            <h2>Servicios contratados</h2>
            <AddServiceModuleButton
              client={client}
              label="Gestionar servicios"
              variant="secondary"
            />
          </div>
          {!activeIds.length && <p className={s.cardBody}>No hay servicios activos.</p>}
          {activeIds.map((id) => (
            <Link
              key={id}
              className={d.homeAlert + " " + d.serviceRow}
              href={serviceHref(client.slug, id)}
            >
              <span
                className={d.homeAlertMain}
                style={{ overflowWrap: "anywhere" }}
              >
                <strong>{serviceLabel(id)}</strong>
                <span>
                  {[stored.modules[id]?.scope, stored.modules[id]?.leader]
                    .filter(Boolean)
                    .join(" · ") || "Ver módulo"}
                </span>
              </span>
              <ArrowUpRight size={17} aria-hidden="true" />
            </Link>
          ))}
        </section>
      )}
      <div className={d.accountGrid}>
        <section className={s.surface + " " + d.homePanel}>
          <div className={s.cardHead}>
            <h2>Próximas tareas</h2>
            <Link className={s.link} href={root + "/tareas"}>
              Ver tareas
            </Link>
          </div>
          {pending.length ? (
            pending.slice(0, 6).map((t) => (
              <Link
                key={t.id}
                className={d.homeAlert}
                href={root + "/tareas?task=" + encodeURIComponent(t.id)}
              >
                <span aria-hidden="true" className={d.homeAlertDot} />
                <span
                  className={d.homeAlertMain}
                  style={{ overflowWrap: "anywhere" }}
                >
                  <strong>{t.title}</strong>
                  <span>
                    {[t.owner, t.status, t.due?.split("-").reverse().join("/")]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </Link>
            ))
          ) : (
            <OSEmptyState title="Sin tareas abiertas" icon="registro">
              Las tareas del equipo aparecerán acá.
            </OSEmptyState>
          )}
        </section>
        {content && (
          <section className={s.surface + " " + d.homePanel}>
            <div className={s.cardHead}>
              <h2>Contenidos</h2>
              <Link className={s.link} href={root + "/contenido"}>
                Planificación
              </Link>
            </div>
            {pieces.length ? (
              pieces.slice(0, 6).map((p) => (
                <div key={p.id} className={d.homeAlert}>
                  <span aria-hidden="true" className={d.homeAlertDot} />
                  <span
                    className={d.homeAlertMain}
                    style={{ overflowWrap: "anywhere" }}
                  >
                    <strong>{p.values.titulo || "Sin título"}</strong>
                    <span>{contentState(p)}</span>
                  </span>
                </div>
              ))
            ) : (
              <div className={s.cardBody}>
                <CalendarDays size={21} aria-hidden="true" />
                <p>Todavía no hay piezas cargadas.</p>
              </div>
            )}
            <div className={s.cardActions}>
              <Link className={d.accountLink} href={root + "/contenido?area=lineamientos"}>
                <BookOpen size={16} aria-hidden="true" /> Ver lineamientos <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>
          </section>
        )}
        {manager && (
          <section className={[s.surface,d.homePanel,d.accountWide].join(" ")}>
            <div className={s.cardHead}>
              <h2>Gestión y estrategia</h2>
              <Link className={s.link} href={root + "?view=ficha"}>
                Ficha del cliente
              </Link>
            </div>
            <p className={s.cardBody}>
              {discovery.companyProfile.definition ||
                "Completá el cuestionario o importá material para empezar a definir el negocio."}
            </p>
            <div className={s.cardActions}>
              <Link
                className={d.accountLink}
                href={root + "?view=ficha&ficha=discovery"}
              >
                <Compass size={16} aria-hidden="true" /> Discovery del negocio
              </Link>
              <Link className={d.accountLink} href={root + "?view=documentos"}>
                <Files size={16} aria-hidden="true" /> Archivos y documentos
              </Link>
              <Link className={d.accountLink} href={root + "?view=plan"}>
                <BookOpen size={16} aria-hidden="true" /> Plan de marketing
              </Link>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
