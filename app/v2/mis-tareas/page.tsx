import { V2Chrome } from "../components/v2-chrome";
import { MyTasksScreen } from "../os/screens/lists";

import {getAuthContext} from "../../../lib/auth/session";
import {SharedList} from "../shared-list";
export default async function MyTasksPage() {
  const ctx=await getAuthContext();
  if(ctx)return <SharedList ctx={ctx} view="mis-tareas"/>;
  return (
    <V2Chrome active="mis-tareas" title="Mis tareas" legacy={false}>
      <MyTasksScreen />
    </V2Chrome>
  );
}
