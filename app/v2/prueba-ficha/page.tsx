import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthContext } from "../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import {
  trialOrganization,
  readTrial,
} from "../../../lib/client-profile/trial";
import { guideText, answer, copy } from "../../../lib/client-profile/example";
import { V2Chrome } from "../components/v2-chrome";
import { Trial } from "./trial-view";
export default async function TrialPage() {
  const org = trialOrganization(await getAuthContext());
  if (!org) notFound();
  const result = await readTrial(await createSupabaseServerClient(), org).catch(
    () => ({ state: "failed" as const }),
  );
  return (
    <V2Chrome
      active="clientes"
      title="Taller Nube"
      legacy={false}
      crumbs={[
        { label: "Clientes", href: "/v2/clientes" },
        { label: "Prueba de ficha" },
      ]}
    >
      <div style={{padding:"16px 24px"}}><Link href="/v2/prueba-ficha/estrategia">Probar el cuestionario y los tres informes de Taller Nube →</Link></div>
      <Trial
        initial={result}
        materials={[
          {
            id: "source-presentacion",
            kind: "Documento",
            name: "Presentación de Taller Nube.txt",
            body: guideText,
          },
          {
            id: "piece-pieza-nube",
            kind: "Contenido aprobado",
            name: "Instagram · La frase de nuestra marca",
            body: copy,
          },
          {
            id: "answers",
            kind: "Cuestionario",
            name: "¿Qué cobertura tiene?",
            body: answer,
          },
        ]}
      />
    </V2Chrome>
  );
}
