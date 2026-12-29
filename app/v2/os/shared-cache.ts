import type {PreviewRole} from "./preview-roles";
/* Sólo existe en el navegador, entre el montaje y la salida de la cuenta.
   Nunca se hace fallback a la copia de demostración ante un error de red. */
import type {ServiceModuleState} from "./service-modules";
import type {OsTask,ServiceId} from "./os-data";
type Change = { key: string; value: unknown };
type Status = "saved" | "saving" | "conflict" | "error" | "invalid" | "expired";
import type {EditorialPlan} from "./modules/editorial-plan";
type Data = {
  editorial?:EditorialPlan;
  revision: number;
  document: Record<string, unknown>;
  editable: boolean;
  contentActive?:boolean;
  profileAi?: boolean;
  productionRole?:PreviewRole;
  canAssign?:boolean;
  productionAi?:boolean;
  draftAi?: boolean;
  axisAi?: boolean;
  sketchAi?: boolean;
  example?:boolean;
  attempts?: number;
  manage?: boolean;
  profile?: { revision: number; document: Record<string, unknown> } | null;
};
type Cache = {
  editorial?:EditorialPlan;
  slug: string;
  actor: string;
  edit: boolean;
  manage: boolean;
  profileRevision: number;
  profileError: boolean;
  profileAi: boolean;
  productionRole?:PreviewRole;
  canAssign:boolean;
  productionAi:boolean;
  draftAi: boolean;
  axisAi: boolean;
  sketchAi: boolean;
  example:boolean;
  hasOriginals:boolean;
  attempts: number;
  revision: number;
  entries: Map<string, string>;
  queue: { scope: "profile" | "content"; changes: Record<string, unknown> }[];
  capturing?: boolean;
  running?: Promise<void>;
  status: Status;
  report: (status: Status) => void;
};
let current: Cache | undefined;
const path = (slug: string) =>
  "/api/content-workspace/" + encodeURIComponent(slug);
const prefix = (slug: string) => "client:" + slug + ":";
const stored = (v: unknown) => JSON.stringify({ version: 1, value: v });
const sharedKey =
  /^(?:module:contenidos:[a-z0-9-]{1,60}|content-guidelines:(?:v2|learnings)|service-guidelines:contenidos)$/;
const privateKey = /^(?:knowledge:v1|channels|reports:v1|report-reviews|service-modules|module:(?!contenidos:)[a-z0-9-]+:[a-z0-9-]+)$/;
export const sharedEditorial=(slug:string)=>current?.slug===slug ?current.editorial:undefined;
export const sharedManager = (slug: string) =>
  current ? current.slug === slug && current.manage : undefined;
export const sharedAttempts = () => current?.attempts ?? 0;
export function updateSharedAttempts(slug:string,remaining:number){
  if(current?.slug===slug&&Number.isSafeInteger(remaining)&&remaining>=0)
    current.attempts=Math.min(current.attempts,remaining);
}
export const sharedSketchAi=(slug:string)=>current?.slug===slug&&current.sketchAi;
export const sharedAxisAi=(slug:string)=>current?.slug===slug&&current.axisAi;
export const axisExample=(slug:string)=>current?.slug===slug&&current.example;
export const agencyRole=(base:PreviewRole)=>current?.productionRole||base;
export const canAssignTeam=(slug:string)=>current?.slug===slug&&current.canAssign;
export const sharedProductionAi=(slug:string)=>current?.slug===slug&&current.productionAi;
export const sharedDraftAi = (slug:string) => current?.slug===slug && current.draftAi;
export const sharedProfileAi = () => current?.profileAi === true;
export const profileUnavailable = () => current?.profileError === true;
export const sharedRevisions = () =>
  current && {
    profileRevision: current.profileRevision,
    revision: current.revision,
  };
export const sharedAccess = (slug: string) =>
  current?.slug === slug ? current.edit : undefined;
export const sharedActor = () => current?.actor;
export const sharedRaw = (key: string) =>
  current ? (current.entries.get(key) ?? "") : undefined;
export const sharedHasOriginals=(slug:string)=>current?.slug===slug&&current.hasOriginals;
export const sharedOpen = () => !!current;

export async function openShared(
  slug: string,
  actor: string,
  report: Cache["report"],
  signal: AbortSignal,
) {
  const response = await fetch(path(slug), { cache: "no-store", signal });
  if (!response.ok) throw Error("LOAD");
  const data: Data = await response.json();
  if (signal.aborted) return;
  const entries = new Map<string, string>();
  for (const [k, v] of Object.entries(data.document)) {
    if (sharedKey.test(k)) entries.set(prefix(slug) + k, stored(v));
  }
  for (const [key, value] of Object.entries(data.profile?.document ?? {})) {
    if (privateKey.test(key)) entries.set(prefix(slug) + key, stored(value));
  }
  const contracts=data.profile?.document["service-modules"] as ServiceModuleState|undefined;
  const ids:ServiceId[]=contracts?Object.values(contracts.modules).filter(m=>m.active).map(m=>m.serviceId):data.contentActive===false?[]:["contenidos"];
  const workflow = data.document.workflow as
    { tasks: unknown[]; seq: number } | undefined;
  const extraTasks=(data.profile?.document["service-tasks"]??[]) as OsTask[];
  entries.set(
    "workspace",
    stored({
      tasks: [...(workflow?.tasks??[]),...extraTasks],
      seq: workflow?.seq || 150,
      services: { [slug]: ids },
      ideas: [],
      ideaSeq: 40,
      role: "admin",
      notifications: [],
    }),
  );
  const cache: Cache = {
    slug,
    actor,
    entries,
    editorial:data.editorial,
    edit: data.editable,
    manage: !!data.manage && !!data.profile,
    profileAi: !!data.profileAi,
    productionRole:data.productionRole,
    canAssign:!!data.canAssign,
    productionAi:!!data.productionAi,
    draftAi: !!data.draftAi,
    axisAi:!!data.axisAi,
    sketchAi:!!(data.sketchAi||data.draftAi),
    example:!!data.example,
    hasOriginals:!!data.document["content-originals:v1"],
    attempts: data.attempts ?? 0,
    profileError: !!data.manage && !data.profile,
    profileRevision: data.profile?.revision ?? 0,
    revision: data.revision,
    status: "saved",
    report,
    queue: [],
  };
  current = cache;
  signal.addEventListener(
    "abort",
    () => {
      if (current === cache) current = undefined;
    },
    { once: true },
  );
}
function update(c: Cache, status: Status) {
  c.status = status;
  if (c === current) c.report(status);
}
async function send(c: Cache) {
  while (c.queue.length) {
    update(c, "saving");
    try {
      const { scope, changes } = c.queue[0];
      const field = scope === "profile" ? "profileRevision" : "revision";
      const response = await fetch(path(c.slug), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, revision: c[field], changes }),
      });
      if (!response.ok) {
        update(
          c,
          response.status === 409
            ? "conflict"
            : [401, 403].includes(response.status)
              ? "expired"
              : [413, 422].includes(response.status)
                ? "invalid"
                : "error",
        );
        return;
      }
      const { revision } = await response.json();
      if (revision !== c[field] + 1) throw Error("REVISION");
      c[field] = revision;
      c.queue.shift();
      if(c===current&&scope==="content"&&(changes.workflow||changes["module:contenidos:calendarios"]))window.dispatchEvent(new Event("avans-content-saved"));
    } catch {
      update(c, "error");
      return;
    }
  }
  update(c, "saved");
}
function pump(c: Cache) {
  c.running ??= send(c).finally(() => {
    c.running = undefined;
  });
  return c.running;
}
export function sharedWrite(writes: Change[]) {
  const c = current;
  if (!c || c.capturing) return false;
  const changes: Record<string, unknown> = {};
  const profile: Record<string, unknown> = {};
  for (const { key, value } of writes) {
    const k = key.startsWith(prefix(c.slug))
      ? key.slice(prefix(c.slug).length)
      : "";
    if (key.startsWith("client:") && !k) return false;
    if (sharedKey.test(k)) changes[k] = value;
    if (privateKey.test(k)) profile[k] = value;
    if (key === "workspace") {
      const v = value as { tasks: OsTask[]; seq: number };
      const privateTask=(task:OsTask)=>task.id.startsWith("SVC-");
      const privateTasks=v.tasks.filter(privateTask);
      const old = JSON.parse(c.entries.get(key)!).value;
      if(JSON.stringify(privateTasks)!==JSON.stringify(old.tasks.filter(privateTask)))profile["service-tasks"]=privateTasks;
      const wf = {
        tasks: v.tasks.filter((t) => t.clientSlug === c.slug&&!privateTask(t)),
        seq: v.seq,
        services: { [c.slug]: ["contenidos"] },
        ideas: [],
      };
      if (
        JSON.stringify(wf.tasks) !== JSON.stringify(old.tasks.filter((t:OsTask)=>!privateTask(t))) ||
        wf.seq !== old.seq
      )
        changes.workflow = wf;
    }
  }
  const content = Object.keys(changes).length > 0,
    management = Object.keys(profile).length > 0;
  const save = content || management;
  if (
    (content && !c.edit) ||
    (management && !c.manage) ||
    (content && management) ||
    (save && !["saved", "saving"].includes(c.status))
  )
    return false;
  for (const { key, value } of writes) c.entries.set(key, stored(value));
  if (save) {
    c.queue.push(
      management
        ? { scope: "profile", changes: profile }
        : { scope: "content", changes },
    );
    void pump(c);
  }
  for (const { key } of writes)
    window.dispatchEvent(
      new CustomEvent("avans-os-local-storage", { detail: { key } }),
    );
  return true;
}
export const pendingShared = () => !!current?.queue.length || !!current?.capturing;
export const retrySave = () => {
  if (current?.status === "error") void pump(current);
};
export async function ensureSharedSaved() {
  const c = current;
  if (!c) return;
  await c.running;
  if (c !== current || c.queue.length || c.capturing)
    throw Error(
      "Hay cambios sin guardar. Revisá la conexión antes de pedirle una respuesta a la IA.",
    );
}

async function postIdea(slug:string,body:FormData){
  const result=await fetch(path(slug)+"/ideas",{method:"POST",body,cache:"no-store"});
  if(result.status===409)throw Error("CONFLICT");
  if(!result.ok)throw Error("SAVE");
  const {revision,record}=await result.json();
  if(!Number.isSafeInteger(revision)||revision<1||record?.client!==slug||record.id!==body.get("id"))throw Error("RELOAD");
  return {revision,record};
}

export async function saveGlobalIdea(client:{slug:string;id:string},body:FormData){
  if(current)throw Error("BUSY");
  body.set("target",client.id);
  await postIdea(client.slug,body);
}

// La captura es un alta atómica independiente. El audio jamás se serializa
// en el documento de trabajo y la UI confirma sólo la versión aceptada.
export async function saveSharedIdea(slug:string,body:FormData){
  const cache=current;
  if(!cache?.edit||cache.slug!==slug)throw Error("ACCESS");
  await ensureSharedSaved();
  if(current!==cache||cache.status!=="saved")throw Error("BUSY");
  body.set("revision",String(cache.revision));
  const key=prefix(slug)+"module:contenidos:ideas";
  const before=JSON.parse(cache.entries.get(key)||'{"value":[]}').value;
  update(cache,"saving");
  cache.capturing=true;
  try{
    const {revision,record}=await postIdea(slug,body);
    if(revision!==cache.revision+1)throw Error("RELOAD");
    cache.entries.set(key,stored([record,...before]));
    cache.revision=revision;
    if(cache===current)window.dispatchEvent(new CustomEvent("avans-os-local-storage",{detail:{key}}));
  }finally{
    cache.capturing=false;
    update(cache,"saved");
  }
}

// Los originales y los roles se guardan en sus rutas y comparten la revisión de la cuenta.
export const sharedOriginalWrite=(slug:string,write:(revision:number)=>Promise<number>)=>sharedRevisionWrite(slug,write,"original");
export async function sharedRevisionWrite(slug:string,write:(revision:number)=>Promise<number>,kind:"original"|"team"){
  const cache=current;
  if(!cache?.edit||cache.slug!==slug)throw Error("El contenido es de solo lectura.");
  await ensureSharedSaved();
  if(cache!==current||cache.status!=="saved"||cache.capturing)throw Error("Esperá que se guarde la pieza.");
  cache.capturing=true;
  update(cache,"saving");
  try{
    const next=await write(cache.revision);
    if(next!==cache.revision+1)throw Error("Actualizá la cuenta para verificar el cambio.");
    cache.revision=next;
    if(kind==="original")cache.hasOriginals=true;
    else window.dispatchEvent(new Event("avans-content-saved"));
  }finally{
    cache.capturing=false;
    update(cache,"saved");
  }
}
