import { V2Chrome } from "../components/v2-chrome";
import { ApprovalsScreen } from "../os/screens/lists";

import {getAuthContext} from "../../../lib/auth/session";
import {SharedList} from "../shared-list";
export default async function ApprovalsPage() {
  const ctx=await getAuthContext();
  if(ctx)return <SharedList ctx={ctx} view="aprobaciones"/>;
  return (
    <V2Chrome active="aprobaciones" title="Aprobaciones" legacy={false}>
      <ApprovalsScreen />
    </V2Chrome>
  );
}
