import { notFound } from "next/navigation";
import { getAuthContext } from "../../../../lib/auth/session";
import { trialOrganization } from "../../../../lib/client-profile/trial";
import { strategyExample } from "../../../../lib/client-profile/strategy-example";
import { V2Chrome } from "../../components/v2-chrome";
import { ExampleStrategy } from "./example-strategy";
export default async function ExamplePage() {
  if (!trialOrganization(await getAuthContext())) notFound();
  const { knowledge, sources } = await strategyExample();
  return (
    <V2Chrome
      active="clientes"
      title="Taller Nube"
      legacy={false}
      crumbs={[
        { label: "Clientes", href: "/v2/clientes" },
        { label: "Prueba de estrategia" },
      ]}
    >
      <ExampleStrategy initial={knowledge} sources={sources} />
    </V2Chrome>
  );
}
