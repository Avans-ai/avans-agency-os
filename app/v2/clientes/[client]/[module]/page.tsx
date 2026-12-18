import {getAuthContext} from "../../../../../lib/auth/session";
import {getAccount} from "../../../../../lib/content-workspace/access";
import {SharedContent} from "../../../os/shared-content";
import type {OsClient} from "../../../os/os-data";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { V2Chrome } from "../../../components/v2-chrome";
import { osClients } from "../../../os/os-data";
import { ClientServiceWorkspace } from "../../../os/screens/client-service-workspace";
import { ClientTasksWorkspace } from "../../../os/screens/client-tasks-workspace";
import { serviceWorkspaceByRoute, serviceWorkspaces } from "../../../os/service-workspace-data";
import { getClient } from "../../../os/selectors";
import { OSSkeletonRows } from "../../../os/ui";

export function generateStaticParams() {
  return osClients.flatMap((client) => [
    ...serviceWorkspaces.map((service) => ({ client: client.slug, module: service.route })),
    { client: client.slug, module: "tareas" },
    { client: client.slug, module: "reportes" },
  ]);
}

export default async function ClientServicePage({ params }: { params: Promise<{ client: string; module: string }> }) {
  const { client: clientSlug, module: moduleSlug } = await params;
  const ctx=await getAuthContext();
  if(ctx&&moduleSlug==="contenido"){
    const account=await getAccount(ctx,clientSlug);
    const service=serviceWorkspaceByRoute("contenido");
    if(!account||!service)notFound();
    const client:OsClient={
      slug:account.slug,name:account.name,initials:account.name.slice(0,2).toUpperCase(),since:"",services:["contenidos"],
      owner:"",bubble:"",status:"al-dia",nextMilestone:{label:"",date:""},feeMonthly:0,contractUntil:"",
      context:{text:"",updated:"",objective:"",channels:"",nextMeeting:""},team:[],contacts:[],nextSteps:[]
    };
    return <V2Chrome active="clientes" title={client.name+" · Contenidos"} legacy={false}
      crumbs={[{label:"Clientes",href:"/v2/clientes"},{label:client.name}]}>
      <Suspense fallback={<OSSkeletonRows rows={5} label="Abriendo contenidos…" />}>
        <SharedContent key={account.id} slug={account.slug} role={account.role} actor={ctx.name||ctx.email}>
          <ClientServiceWorkspace client={client} service={service} />
        </SharedContent>
      </Suspense>
    </V2Chrome>;
  }
  const client = getClient(clientSlug);
  if (!client) notFound();

  if (moduleSlug === "reportes") redirect(`/v2/clientes/${client.slug}?view=reportes`);

  const crumbs = (label: string) => [
    { label: "Operaciones", href: "/v2/clientes" },
    { label: "Clientes", href: "/v2/clientes" },
    { label: client.name, href: `/v2/clientes/${client.slug}` },
    { label },
  ];

  if (moduleSlug === "tareas") {
    return (
      <V2Chrome active="clientes" title={`${client.name} · Tareas`} legacy={false} crumbs={crumbs("Tareas")}>
        <Suspense fallback={<OSSkeletonRows rows={5} label="Cargando tareas…" />}>
          <ClientTasksWorkspace client={client} />
        </Suspense>
      </V2Chrome>
    );
  }

  const service = serviceWorkspaceByRoute(moduleSlug);
  if (!service) notFound();

  return (
    <V2Chrome active="clientes" title={`${client.name} · ${service.label}`} legacy={false} crumbs={crumbs(service.label)}>
      <Suspense fallback={<OSSkeletonRows rows={5} label={`Cargando ${service.label}…`} />}>
        <ClientServiceWorkspace client={client} service={service} />
      </Suspense>
    </V2Chrome>
  );
}
