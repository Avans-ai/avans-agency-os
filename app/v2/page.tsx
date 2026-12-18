import {getAuthContext} from "./../../lib/auth/session";
import {SharedList} from "./shared-list";
import { V2Chrome } from "./components/v2-chrome";
import { CommandCenter } from "./os/screens/command-center";

export default async function V2Page() {
  const ctx=await getAuthContext();
  if(ctx?.memberships.some(m=>m.organizationSlug))return <SharedList ctx={ctx}/>;
  return (
    <V2Chrome active="command-center" title="Inicio" legacy={false}>
      <CommandCenter />
    </V2Chrome>
  );
}
