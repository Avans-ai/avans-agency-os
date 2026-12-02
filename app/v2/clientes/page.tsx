import { Suspense } from "react";
import { authMode } from "../../../lib/auth/config";
import { V2Chrome } from "../components/v2-chrome";
import { ClientsRestructured } from "../os/screens/clients-restructured";
import { OSSkeletonRows } from "../os/ui";
import { SharedClientsDirectory } from "./shared-clients-directory";

type Query = Promise<{ page?: string | string[] }>;

export default function ClientsPage({ searchParams }: { searchParams: Query }) {
  if (authMode() !== "preview") return <SharedClientsDirectory searchParams={searchParams} />;

  return (
    <V2Chrome active="clientes" title="Clientes" legacy={false}>
      <Suspense fallback={<OSSkeletonRows rows={5} label="Cargando clientes…" />}>
        <ClientsRestructured />
      </Suspense>
    </V2Chrome>
  );
}
