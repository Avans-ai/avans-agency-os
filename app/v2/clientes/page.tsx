import {getAuthContext} from "../../../lib/auth/session";
import {SharedList} from "../shared-list";
import { Suspense } from "react";
import { V2Chrome } from "../components/v2-chrome";
import { ClientsRestructured } from "../os/screens/clients-restructured";
import { OSSkeletonRows } from "../os/ui";

export default async function ClientsPage({searchParams}:{searchParams:Promise<{q?:string}>}) {
  const ctx=await getAuthContext();
  if(ctx)return <SharedList ctx={ctx} query={String((await searchParams).q??"")}/>;
  return (
    <V2Chrome active="clientes" title="Clientes" legacy={false}>
      <Suspense fallback={<OSSkeletonRows rows={5} label="Cargando clientes…" />}>
        <ClientsRestructured />
      </Suspense>
    </V2Chrome>
  );
}
