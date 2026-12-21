import {sharedClient,SharedClientPage} from "../../../../shared-client-page";
import { notFound } from "next/navigation";
import { getClient } from "../../../../../os/selectors";
import { QuestionnairePrint } from "../../../../../os/knowledge/intake/questionnaire-print";
export const metadata = {
  title: "Cuestionario inicial · Avans",
  robots: { index: false, follow: false },
};
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ client: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const { client: slug } = await params;
  const account=await sharedClient(slug);
  if(account)return <SharedClientPage account={account} section="print" filled={(await searchParams).mode==="filled"}/>;
  const client = getClient(slug);
  if (!client) notFound();
  const { mode } = await searchParams;
  return (
    <QuestionnairePrint
      client={client}
      mode={mode === "filled" ? "filled" : "blank"}
    />
  );
}
