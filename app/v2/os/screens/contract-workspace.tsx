"use client";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { moduleCollections } from "../modules/collections";
import { CollectionView } from "../modules/collection-view";
import { useServiceModules } from "../service-modules";
import { sharedManager } from "../shared-cache";
import {
  type ServiceWorkspaceConfig,
  serviceHref,
} from "../service-workspace-data";
import type { OsClient } from "../os-data";
import { useOsStore } from "../os-store";
import { ClientOperationNav } from "./client-operation-nav";
import { SharedTasks } from "./shared-tasks";
import { ClientServiceWorkspace } from "./client-service-workspace";
import s from "../os.module.css";
import d from "./director-update.module.css";
import { buttonClass } from "../ui";
export function ContractWorkspace({
  client,
  service,
}: {
  client: OsClient;
  service: ServiceWorkspaceConfig;
}) {
  const { servicesOf, localHydrated } = useOsStore();
  const { stored } = useServiceModules(client);
  const q = useSearchParams();
  if (!localHydrated) return <p role="status">Abriendo servicio…</p>;
  const meta = stored.modules[service.id];
  if (!servicesOf(client.slug).includes(service.id))
    return (
      <>
        <ClientOperationNav client={client} />
        <section className={d.clientBody}>
          <h2>{service.label} está inactivo</h2>
          <p>El historial se conserva en la cuenta.</p>
        </section>
      </>
    );
  if (service.id === "contenidos")
    return <ClientServiceWorkspace client={client} service={service} />;
  if (!sharedManager(client.slug))
    return <p role="alert">No tenés acceso a este módulo.</p>;
  const sections = moduleCollections[service.id];
  const tab = q.get("seccion");
  const selected = sections.find((x) => x.id === tab) ?? sections[0];
  return (
    <>
      <ClientOperationNav client={client} active={service.id} />
      <main className={d.clientBody}>
        <div className={d.accountStack}>
          <header
            className={[s.surface, d.homePanel, s.cardBody].join(" ")}
            style={{ overflowWrap: "anywhere" }}
          >
            <span className={s.rotulo}>
              Servicio contratado · {client.name}
            </span>
            <h1 style={{ fontSize: 28, margin: "6px 0" }}>{service.label}</h1>
            <p>{meta?.scope || service.description}</p>
            <span className={s.cellSub}>
              {[
                meta?.leader && "Responsable · " + meta.leader,
                meta?.startDate &&
                  "Desde el " + meta.startDate.split("-").reverse().join("/"),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </header>
          <nav
            className={s.actions}
            aria-label={"Secciones de " + service.label}
          >
            {[...sections, { id: "tareas", label: "Tareas" }].map((x) => {
              const current =
                x.id === (tab === "tareas" ? "tareas" : selected.id);
              return (
                <Link
                  key={x.id}
                  className={buttonClass(current ? "dark" : "secondary", true)}
                  aria-current={current ? "page" : undefined}
                  href={
                    serviceHref(client.slug, service.id) + "?seccion=" + x.id
                  }
                >
                  {x.label}
                </Link>
              );
            })}
            <Link
              className={s.link}
              href={
                "/v2/clientes/" +
                client.slug +
                "?view=plan#plan-" +
                (service.id === "estrategia"
                  ? "lineamientos-generales"
                  : service.id)
              }
            >
              Ver plan
            </Link>
          </nav>
          {tab === "tareas" ? (
            <SharedTasks client={client} embedded service={service.id} />
          ) : (
            <CollectionView
              key={selected.id}
              client={client}
              serviceId={service.id}
              def={selected}
              editable
            />
          )}
        </div>
      </main>
    </>
  );
}
