/* Sólo existe en el navegador, entre el montaje y la salida de la cuenta.
   Nunca se hace fallback a la copia de demostración ante un error de red. */
type Change = { key: string; value: unknown };
type Status = "saved" | "saving" | "conflict" | "error" | "invalid" | "expired";
type Data = {
  revision: number;
  document: Record<string, unknown>;
  editable: boolean;
};
type Cache = {
  slug: string;
  actor: string;
  edit: boolean;
  revision: number;
  entries: Map<string, string>;
  queue: Record<string, unknown>[];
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
export const sharedAccess = (slug: string) =>
  current?.slug === slug ? current.edit : undefined;
export const sharedActor = () => current?.actor;
export const sharedRaw = (key: string) =>
  current ? (current.entries.get(key) ?? "") : undefined;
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
  const workflow = data.document.workflow as
    { tasks: unknown[]; seq: number } | undefined;
  entries.set(
    "workspace",
    stored({
      tasks: workflow?.tasks || [],
      seq: workflow?.seq || 150,
      services: { [slug]: ["contenidos"] },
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
    edit: data.editable,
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
      const response = await fetch(path(c.slug), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: c.revision, changes: c.queue[0] }),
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
      if (revision !== c.revision + 1) throw Error("REVISION");
      c.revision = revision;
      c.queue.shift();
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
  if (!c) return false;
  const changes: Record<string, unknown> = {};
  for (const { key, value } of writes) {
    const k = key.startsWith(prefix(c.slug))
      ? key.slice(prefix(c.slug).length)
      : "";
    if (sharedKey.test(k)) changes[k] = value;
    if (key === "workspace") {
      const v = value as { tasks: { clientSlug?: string }[]; seq: number };
      const wf = {
        tasks: v.tasks.filter((t) => t.clientSlug === c.slug),
        seq: v.seq,
        services: { [c.slug]: ["contenidos"] },
        ideas: [],
      };
      const old = JSON.parse(c.entries.get(key)!).value;
      if (
        JSON.stringify(wf.tasks) !== JSON.stringify(old.tasks) ||
        wf.seq !== old.seq
      )
        changes.workflow = wf;
    }
  }
  const save = Object.keys(changes).length > 0;
  if (save && (!c.edit || !["saved", "saving"].includes(c.status)))
    return false;
  for (const { key, value } of writes) c.entries.set(key, stored(value));
  if (save) {
    c.queue.push(changes);
    void pump(c);
  }
  for (const { key } of writes)
    window.dispatchEvent(
      new CustomEvent("avans-os-local-storage", { detail: { key } }),
    );
  return true;
}
export const pendingShared = () => !!current?.queue.length;
export const retrySave = () => {
  if (current?.status === "error") void pump(current);
};
export async function ensureSharedSaved() {
  const c = current;
  if (!c) return;
  await c.running;
  if (c !== current || c.queue.length)
    throw Error(
      "Hay cambios sin guardar. Revisá la conexión antes de pedirle una respuesta a la IA.",
    );
}
