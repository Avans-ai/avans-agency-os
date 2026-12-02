"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PILOT_TASK_STATUSES, type PilotTask, type PilotTaskStatus, type PilotTaskWorkspace } from "../../../../lib/tasks/pilot-types";
import { Badge, buttonClass, LinkButton, OSEmptyState, OSInlineAlert, OSSkeletonRows, PageHead } from "../ui";
import s from "./shared-client-tasks.module.css";

const statusLabel: Record<PilotTaskStatus, string> = {
  pendiente: "Pendiente",
  en_progreso: "En progreso",
  bloqueada: "Bloqueada",
  completada: "Completada",
  cancelada: "Cancelada",
};

type Draft = { title: string; serviceId: string; assigneeId: string | null; dueAt: string | null };
type Notice = { text: string; error: boolean };

function responseMessage(status: number) {
  if (status === 401) return "Tu sesión venció. Volvé a ingresar.";
  if (status === 403) return "Tu cuenta no tiene permiso para esta acción.";
  if (status === 404) return "El cliente o la tarea ya no están disponibles para tu cuenta.";
  if (status === 409) return "Otro integrante actualizó la tarea. Revisá el estado actual antes de volver a cambiarlo.";
  if (status === 400 || status === 422) return "Revisá el título, el módulo, el responsable y el vencimiento.";
  return "No se pudo confirmar la operación. Revisá la conexión y volvé a intentar.";
}

function CreateTaskForm({ workspace, busy, onCreate }: {
  workspace: PilotTaskWorkspace; busy: boolean; onCreate: (draft: Draft) => Promise<boolean>;
}) {
  const [chosenService, chooseService] = useState("");
  const available = workspace.services.filter(service => service.canEdit);
  if (!available.length) return null;
  const serviceId = available.find(service => service.id === chosenService)?.id ?? available[0].id;
  const people = workspace.assignees.filter(person => person.serviceIds.some(scope => scope === null || scope === serviceId));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const title = String(fields.get("title") ?? "").trim();
    if (!title) {
      const input = form.elements.namedItem("title") as HTMLInputElement;
      input.setCustomValidity("Escribí un título para la tarea.");
      input.reportValidity();
      return;
    }
    const saved = await onCreate({
      title, serviceId,
      assigneeId: String(fields.get("assigneeId") || "") || null,
      dueAt: String(fields.get("dueAt") || "") || null,
    });
    if (saved) {
      form.reset();
      chooseService("");
    }
  }

  return (
    <section className={s.panel} aria-labelledby="create-shared-task">
      <h2 id="create-shared-task">Nueva tarea</h2>
      <form className={s.fields} onSubmit={submit}>
        <label>Título<input type="text" name="title" maxLength={200} required disabled={busy}
          onInput={event => event.currentTarget.setCustomValidity("")} /></label>
        <label><span id="shared-task-service-label">Módulo</span><select aria-labelledby="shared-task-service-label" name="serviceId" value={serviceId} onChange={event => chooseService(event.target.value)} disabled={busy}>
          {available.map(service => <option key={service.id} value={service.id}>{service.label}</option>)}
        </select></label>
        <label><span id="shared-task-owner-label">Responsable</span><select aria-labelledby="shared-task-owner-label" key={serviceId} name="assigneeId" defaultValue="" disabled={busy}>
          <option value="">Sin asignar</option>
          {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select></label>
        <label>Vencimiento<input name="dueAt" type="date" disabled={busy} /></label>
        <button className={buttonClass()} type="submit" disabled={busy}>Crear tarea</button>
      </form>
    </section>
  );
}

export function SharedClientTasks({ clientKey }: { clientKey: string }) {
  const endpoint = `/api/v2/clients/${encodeURIComponent(clientKey)}/tasks`;
  const [workspace, setWorkspace] = useState<PilotTaskWorkspace | null>(null);
  const [loadError, setLoadError] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const read = useRef<AbortController | null>(null);
  const write = useRef<AbortController | null>(null);
  const creation = useRef<{ payload: string; requestId: string } | null>(null);

  const refresh = useCallback(async () => {
    if (write.current) return;
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    try {
      const res = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!res.ok || res.redirected) {
        setWorkspace(null);
        setLoadError(res.redirected ? 401 : res.status);
        return;
      }
      const data: PilotTaskWorkspace = await res.json();
      if (controller.signal.aborted) return;
      setWorkspace(data);
      setLoadError(null);
    } catch {
      if (!controller.signal.aborted) {
        setWorkspace(null);
        setLoadError(503);
      }
    }
  }, [endpoint]);

  useEffect(() => {
    const initialRead = window.setTimeout(() => void refresh(), 0);
    function onVisible() { if (document.visibilityState === "visible") void refresh(); }
    const interval = window.setInterval(onVisible, 15_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearTimeout(initialRead);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      read.current?.abort();
      write.current?.abort();
    };
  }, [refresh]);

  async function save(method: "POST" | "PATCH", body: object, confirmation: string) {
    if (write.current) return false;
    read.current?.abort();
    const controller = new AbortController();
    write.current = controller;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(endpoint, {
        method, signal: controller.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (controller.signal.aborted) return false;
      if (!res.ok || res.redirected) {
        setNotice({ error: true, text: responseMessage(res.redirected ? 401 : res.status) });
        return false;
      }
      const { task }: { task: PilotTask } = await res.json();
      if (controller.signal.aborted) return false;
      if (!task?.id || !Number.isInteger(task.revision)) throw new Error("Respuesta incompleta");
      setWorkspace(current => {
        if (!current) return current;
        const found = current.tasks.some(item => item.id === task.id);
        const tasks = found ? current.tasks.map(item => item.id === task.id ? task : item) : [task, ...current.tasks];
        return { ...current, tasks };
      });
      setNotice({ error: false, text: confirmation });
      return true;
    } catch {
      if (!controller.signal.aborted) setNotice({ error: true, text: responseMessage(503) });
      return false;
    } finally {
      write.current = null;
      if (!controller.signal.aborted) {
        setBusy(false);
        void refresh();
      }
    }
  }

  async function create(draft: Draft) {
    const payload = JSON.stringify(draft);
    if (creation.current?.payload !== payload) creation.current = { payload, requestId: crypto.randomUUID() };
    const saved = await save("POST", { ...draft, requestId: creation.current.requestId }, "Tarea creada.");
    if (saved) creation.current = null;
    return saved;
  }

  function update(task: PilotTask, status: PilotTaskStatus) {
    void save("PATCH", { id: task.id, revision: task.revision, status }, "Estado actualizado.");
  }

  const groups = new Map<string | null, PilotTask[]>();
  for (const task of workspace?.tasks ?? []) {
    const list = groups.get(task.assigneeId) ?? [];
    list.push(task);
    groups.set(task.assigneeId, list);
  }
  return (
    <main className={s.page}>
      <nav aria-label="Navegación del cliente"><LinkButton href="/v2/clientes" small>Volver a clientes</LinkButton></nav>
      <PageHead title={workspace ? `Tareas de ${workspace.client.name}` : "Tareas del cliente"}
        actions={<button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => void refresh()}>Actualizar</button>} />
      {notice && <OSInlineAlert tone={notice.error ? "error" : "info"} title={notice.text} />}
      {loadError !== null && <OSInlineAlert title={responseMessage(loadError)} action={loadError === 401
        ? <LinkButton href="/ingresar" small>Ingresar</LinkButton> : undefined} />}
      {!workspace && loadError === null && <OSSkeletonRows label="Cargando tareas…" />}
      {workspace && <>
        <CreateTaskForm workspace={workspace} onCreate={create} busy={busy} />
        <section className={s.panel} aria-labelledby="tasks-by-owner">
          <h2 id="tasks-by-owner">Tareas por responsable</h2>
          {!workspace.tasks.length && <OSEmptyState title="Sin tareas para mostrar" />}
          {Array.from(groups, ([owner, tasks]) => <section className={s.group} key={owner ?? "unassigned"}>
            <h3>{owner ? workspace.assignees.find(person => person.id === owner)?.name ?? "Responsable asignado" : "Sin asignar"}</h3>
            <ul>{tasks.map(task => <li key={task.id}>
              <div className={s.task}>
                <strong>{task.title}</strong>
                <small>{workspace.services.find(service => service.id === task.serviceId)?.label ?? (task.serviceId ? "Módulo inactivo" : "General")}
                  {task.dueAt && <> · Vence el <time dateTime={task.dueAt}>{task.dueAt.slice(0, 10).split("-").reverse().join("/")}</time></>}
                </small>
              </div>
              {task.canEdit ? <div className={s.actions}>
                <select value={task.status} aria-label={`Estado de ${task.title}`} disabled={busy}
                  onChange={event => update(task, event.target.value as PilotTaskStatus)}>
                  {PILOT_TASK_STATUSES.map(status => <option value={status} key={status}>{statusLabel[status]}</option>)}
                </select>
                {task.status !== "completada" && task.status !== "cancelada" &&
                  <button className={buttonClass("secondary", true)} disabled={busy} onClick={() => update(task, "completada")}>Completar</button>}
              </div> : <Badge tone="stone">{statusLabel[task.status]}</Badge>}
            </li>)}</ul>
          </section>)}
        </section>
      </>}
    </main>
  );
}
