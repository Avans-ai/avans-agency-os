import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getAuthContext } from "../../../lib/auth/session";
import { isExampleSlug } from "../../../lib/content-workspace/axis-example";
import { previewAccount } from "../../../lib/content-workspace/axis-preview";
import { getAccount } from "../../../lib/content-workspace/access";
import { V2Chrome } from "../components/v2-chrome";
import { SharedContent } from "../os/shared-content";
import { ClientWorkspace } from "../os/screens/client-workspace";

import { ContractWorkspace } from "../os/screens/contract-workspace";
import { SharedTasks } from "../os/screens/shared-tasks";
import { serviceWorkspaceByRoute } from "../os/service-workspace-data";
import { OSSkeletonRows } from "../os/ui";
import { QuestionnairePrint } from "../os/knowledge/intake/questionnaire-print";
import type { OsClient } from "../os/os-data";

export async function sharedClient(slug: string) {
  const ctx = await getAuthContext();
  if (!ctx) return null;
  const account = isExampleSlug(slug) ? await previewAccount(ctx,slug) : await getAccount(ctx, slug);
  if (!account) notFound();
  return { ...account, actor: ctx.name || ctx.email };
}
export function SharedClientPage({
  account,
  section = "inicio",
  filled = false,
}: {
  account: NonNullable<Awaited<ReturnType<typeof sharedClient>>>;
  section?: string;
  filled?: boolean;
}) {
  const url = "/v2/clientes/" + account.slug;
  if (["gestion", "ficha", "reportes", "documentos", "plan"].includes(section))
    redirect(url + "?view=" + section);
  const service=serviceWorkspaceByRoute(section);
  if (!["inicio","tareas","print"].includes(section)&&(!service||service.id!=="contenidos"&&!account.manage))notFound();
  const client: OsClient = {
    slug: account.slug,
    name: account.name,
    initials: account.name.slice(0, 2).toUpperCase(),
    since: "",
    services: ["contenidos"],
    owner: "",
    bubble: "",
    status: "al-dia",
    nextMilestone: { label: "", date: "" },
    feeMonthly: 0,
    contractUntil: "",
    context: {
      text: "",
      updated: "",
      objective: "",
      channels: "",
      nextMeeting: "",
    },
    team: [],
    contacts: [],
    nextSteps: [],
  };
  const label = service?.label ?? (section === "contenido"
      ? "Contenidos"
      : section === "tareas"
        ? "Tareas"
        : "Inicio");
  const page = (
    <Suspense fallback={<OSSkeletonRows rows={5} label="Abriendo cuenta…" />}>
      <SharedContent
        key={account.id}
        slug={account.slug}
        role={account.role}
        actor={account.actor}
      >
        {section === "print" ? (
          <QuestionnairePrint
            client={client}
            mode={filled ? "filled" : "blank"}
          />
        ) : service ? (
          <ContractWorkspace client={client} service={service}/>
        ) : section === "tareas" ? (
          <SharedTasks client={client} />
        ) : (
          <ClientWorkspace client={client} />
        )}
      </SharedContent>
    </Suspense>
  );
  if (section === "print") {
    if (!account.manage) notFound();
    return page;
  }
  return (
    <V2Chrome
      active="clientes"
      title={section === "inicio" ? client.name : client.name + " · " + label}
      legacy={false}
      crumbs={[
        { label: "Clientes", href: "/v2/clientes" },
        { label: client.name, href: url },
        ...(section === "inicio" ? [] : [{ label }]),
      ]}
    >
      {page}
    </V2Chrome>
  );
}
