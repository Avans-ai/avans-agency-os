"use client";
import { sharedOpen } from "../shared-cache";

import { ProfileLibrary } from "../knowledge/profile-library";
import { ProfileProducts } from "../knowledge/profile-products";
import { ProfileGlossary } from "../knowledge/profile-glossary";
import { BenchmarkView } from "../knowledge/benchmark-view";
import { PlanView } from "../knowledge/plan-view";
import { DocumentsView } from "../knowledge/documents-view";
import { MarketingDiscoveryView } from "./marketing-discovery";
import { GeneratePresentationButton } from "../knowledge/presentation/presentation-studio";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { QuestionnaireView } from "../knowledge/questionnaire-view";
import { ClientChannelsPanel } from "./client-management-hub";
import type { OsClient } from "../os-data";
import type { ClientBenchmark } from "../../benchmark-data";
import { ClientReports } from "../reports/client-reports";
import { LinkButton } from "../ui";
import s from "../os.module.css";
import sc from "../screens.module.css";
import d from "./director-update.module.css";

export type ClientManagementView =
  "ficha" | "cuestionario" | "benchmark" | "plan" | "reportes" | "documentos";

/** URLs compartibles de la Ficha del cliente y sus secciones. */
export function questionnaireHref(slug: string) {
  return `/v2/clientes/${slug}?view=ficha&ficha=cuestionario`;
}
export function discoveryHref(slug: string, anchor?: string) {
  return `/v2/clientes/${slug}?view=ficha&ficha=discovery${anchor ? `#${anchor}` : ""}`;
}

export function ClientManagementContent({
  client,
  view,
}: {
  client: OsClient;
  view: ClientManagementView;
  benchmark?: ClientBenchmark;
}) {
  if (view === "ficha" || view === "cuestionario") return <ClientSheet client={client} />;
  if (view === "benchmark")
    return (
      <BenchmarkView
        key={client.slug}
        client={client}
        headerActions={<GeneratePresentationButton client={client} small />}
      />
    );
  if (view === "plan")
    return (
      <PlanView
        key={client.slug}
        client={client}
        headerActions={<GeneratePresentationButton client={client} small />}
      />
    );
  if (view === "reportes") return <ClientReports client={client} />;
  return <ClientFiles key={client.slug} client={client} />;
}

/** Un único espacio global para los archivos de la cuenta. Las revisiones y minutas
 * quedan disponibles como herramientas secundarias, sin competir con la biblioteca. */
function ClientFiles({ client }: { client: OsClient }) {
  return (
    <div className={sc.stack}>
      <ProfileLibrary client={client} />
      <details className={d.fileOperations}>
        <summary>Fuentes, reuniones y cambios para aprobar</summary>
        <DocumentsView client={client} />
      </details>
    </div>
  );
}

function ClientSheet({ client }: { client: OsClient }) {
  const params = useSearchParams();
  const router = useRouter();
  const connected=sharedOpen();
  const sheetTabs = [
    { id: "questionnaire", param: "cuestionario", label: connected?"Preparar ficha":"Cuestionario inicial" },
    { id: "business", param: "discovery", label: "Discovery del negocio" },
    { id: "products", param: "productos", label: "Productos y servicios" },
    { id: "glossary", param: "glosario", label: "Glosario" },
  ] as const;
  type SheetTab = typeof sheetTabs[number]["id"];
  const tab: SheetTab = sheetTabs.find(item => item.param === params.get("ficha"))?.id ?? "questionnaire";
  function setTab(next: SheetTab) {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "ficha");
    url.searchParams.set("ficha", sheetTabs.find(item => item.id === next)!.param);
    router.replace(`${url.pathname}${url.search}`, { scroll: false });
  }
  useEffect(() => {
    if (params.get("view") === "cuestionario") router.replace(questionnaireHref(client.slug));
    if (window.location.hash === "#discovery-cuestionario") {
      const url = new URL(window.location.href);
      url.searchParams.set("view", "ficha");
      url.searchParams.set("ficha", "cuestionario");
      url.hash = "";
      router.replace(`${url.pathname}${url.search}`, { scroll: false });
    }
    if (params.get("ficha") === "materiales") router.replace(`/v2/clientes/${client.slug}?view=documentos`);
  }, [client.slug, params, router]);

  return (
    <div className={sc.stack}>
      <div className={connected?d.sheetTools:sc.stack}>
      <div className={s.pageHead}>
        <div>
          <h2 style={{ margin: 0, fontSize: 24, fontWeight: 500 }}>
            Ficha del cliente
          </h2>

        </div>
      </div>
      {!connected && <details className={d.fileOperations}><summary>Canales y plataformas</summary><ClientChannelsPanel client={client} /></details>}
      <div
        className={d.managementTabs}
        role="tablist"
        aria-label="Secciones de la ficha"
        onKeyDown={(event) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const index = sheetTabs.findIndex(item => item.id === tab);
            const target = event.key === "Home" ? 0 : event.key === "End" ? sheetTabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + sheetTabs.length) % sheetTabs.length;
            const next = sheetTabs[target].id;
            setTab(next);
            document.getElementById(`sheet-tab-${next}`)?.focus();
          }
        }}
      >
        {sheetTabs.map(item => <button key={item.id} type="button" role="tab" id={`sheet-tab-${item.id}`} aria-controls="sheet-panel" tabIndex={tab === item.id ? 0 : -1} aria-selected={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </div>

      </div>
      <div
        id="sheet-panel"
        role="tabpanel"
        aria-labelledby={`sheet-tab-${tab}`}
        className={sc.stack}
      >
        {tab === "questionnaire" ? (
          <section className={sc.stack} aria-label="Cuestionario inicial">
            {!connected&&<div className={s.pageHead}>
              <div>
                <h3 style={{ margin: 0, fontSize: 19, fontWeight: 500 }}>Cuestionario inicial</h3>
                <p>Las respuestas pasan al Discovery después de su revisión.</p>
              </div>
              <LinkButton href={discoveryHref(client.slug)} variant="secondary" small>Ver Discovery</LinkButton>
            </div>}
            <QuestionnaireView key={client.slug} client={client} embedded />
          </section>
        ) : tab === "products" ? <ProfileProducts client={client} /> : tab === "glossary" ? <ProfileGlossary client={client} /> : (
          <MarketingDiscoveryView
            key={client.slug}
            client={client}
            headerActions={<GeneratePresentationButton client={client} small />}
          />
        )}
      </div>
      {connected && <details className={d.fileOperations}><summary>Canales y plataformas</summary><ClientChannelsPanel client={client} /></details>}
    </div>
  );
}
