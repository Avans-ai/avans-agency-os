"use client";
import { serviceLabel, type ServiceId } from "../os-data";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useOsStore } from "../os-store";
import type { OsClient, OsTask, Priority, TaskStatus } from "../os-data";
import { TASK_STATUSES } from "../os-data";
import { sharedManager, sharedAccess, sharedActor } from "../shared-cache";
import { todayIso } from "../metrics/period";
import { ClientOperationNav } from "./client-operation-nav";
import { buttonClass, OSEmptyState } from "../ui";
import { OSModal } from "../overlays";
import s from "../os.module.css";
import d from "./director-update.module.css";
import c from "./shared-tasks.module.css";

export function SharedTasks({
  client,
  embedded = false,
  service,
}: {
  client: OsClient;
  embedded?: boolean;
  service?: ServiceId;
}) {
  const {
    servicesOf,
    tasks,
    createTask,
    editTask,
    setStatus,
    setPriority,
    localHydrated,
  } = useOsStore();
  const params=useSearchParams();
  const active = servicesOf(client.slug);
  const scoped=service??active.find(id=>id===params.get("modulo"));
  const allowed = active.filter(
    (id) =>
      (!scoped || id === scoped) &&
      (id === "contenidos"
        ? sharedAccess(client.slug)
        : sharedManager(client.slug)),
  );
  const editable = allowed.length > 0 && localHydrated;
  const [form, show] = useState<OsTask | "new" | null>(null);
  const [filter, select] = useState("Abiertas");
  const id = params.get("task");
  const today = todayIso();
  const list = tasks
    .filter(
      (t) =>
        t.clientSlug === client.slug &&
        active.includes(t.serviceId ?? "contenidos") &&
        (!scoped || (t.serviceId ?? "contenidos") === scoped) &&
        (t.id === id ||
          filter === "Todas" ||
          (filter === "Abiertas" ? t.status !== "Hecho" : t.status === filter)),
    )
    .sort(
      (a, b) =>
        Number(b.id === id) - Number(a.id === id) ||
        String(a.due).localeCompare(String(b.due)),
    );
  const current = form !== "new" ? form : null;
  const root = "/v2/clientes/" + client.slug;
  return (
    <div>
      {!embedded && <ClientOperationNav client={client} active="tareas" />}
      <section className={embedded ? d.accountStack : d.clientBody}>
        <div className={s.pageHead}>
          <div>
            <span className={s.rotulo}>{client.name}</span>
            <h1>Tareas</h1>
            {!embedded&&scoped&&<Link href={root+"/tareas"}>{serviceLabel(scoped)} · Ver todos los módulos</Link>}
          </div>
          <div className={s.actions}>
            <select
              aria-label="Filtrar tareas"
              className={s.input}
              value={filter}
              onChange={(e) => select(e.target.value)}
            >
              {["Abiertas", "Todas", ...TASK_STATUSES].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            {editable && (
              <button
                type="button"
                className={buttonClass("primary")}
                onClick={() => show("new")}
              >
                Nueva tarea
              </button>
            )}
          </div>
        </div>
        {!list.length ? (
          <OSEmptyState title="Sin tareas en esta vista" icon="registro">
            Las tareas del equipo aparecen acá según el filtro elegido.
          </OSEmptyState>
        ) : (
          list.map((t) => (
            <article className={c.row} key={t.id} data-active={t.id === id}>
              <div>
                <span className={s.rotulo}>
                  {t.id} · {serviceLabel(t.serviceId ?? "contenidos")} ·{" "}
                  {t.workflow?.stage || "Manual"}
                </span>
                <h3>{t.title}</h3>
                <span>
                  {t.owner} ·{" "}
                  <span
                    className={
                      t.status !== "Hecho" && t.due < today ? c.late : ""
                    }
                  >
                    {t.due}
                  </span>
                </span>
                {t.blocked && <p className={c.late}>{t.blocked}</p>}
                <details open={t.id === id}>
                  <summary>Ver detalle</summary>
                  <p>{t.desc}</p>
                  {t.activity?.map((a, i) => (
                    <p key={i}>{a.text}</p>
                  ))}
                </details>
              </div>
              {editable &&
              allowed.includes(t.serviceId ?? "contenidos") &&
              !t.workflow ? (
                <>
                  <select
                    aria-label={"Prioridad de " + t.title}
                    className={s.input}
                    value={t.prio}
                    onChange={(e) =>
                      setPriority(t.id, e.target.value as Priority)
                    }
                  >
                    {["Alta", "Media", "Baja"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <select
                    aria-label={"Estado de " + t.title}
                    className={s.input}
                    value={t.status}
                    onChange={(e) =>
                      setStatus(t.id, e.target.value as TaskStatus)
                    }
                  >
                    {TASK_STATUSES.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <button
                    className={buttonClass("secondary", true)}
                    onClick={() => show(t)}
                  >
                    Editar
                  </button>
                </>
              ) : (
                <>
                  <span>{t.prio}</span>
                  <span>{t.status}</span>
                  {t.workflow && (
                    <Link
                      className={s.link}
                      href={
                        t.workflow.href?.startsWith(root + "/contenido?")
                          ? t.workflow.href
                          : root + "/contenido"
                      }
                    >
                      Abrir pieza
                    </Link>
                  )}
                </>
              )}
            </article>
          ))
        )}
        {form && editable && (
          <OSModal
            title={current ? "Editar tarea" : "Nueva tarea"}
            titleId="shared-task"
            onClose={() => show(null)}
            footer={
              <button
                type="submit"
                className={buttonClass("primary")}
                form="task-edit"
              >
                Guardar tarea
              </button>
            }
          >
            <form
              id="task-edit"
              className={c.form}
              onSubmit={(e) => {
                e.preventDefault();
                const fields = new FormData(e.currentTarget);
                const read = (k: string) => String(fields.get(k) ?? "").trim();
                const due = read("due"),
                  owner = read("owner"),
                  title = read("title");
                const patch = {
                  owner,
                  due,
                  dueKind:
                    due < today
                      ? ("late" as const)
                      : due === today
                        ? ("today" as const)
                        : ("later" as const),
                  desc: read("desc"),
                };
                if (!title || !owner) return;
                if (current)
                  editTask(
                    current.id,
                    { ...patch, title },
                    "actualizó la tarea",
                  );
                else
                  createTask({
                    ...patch,
                    title,
                    clientSlug: client.slug,
                    serviceId:
                      scoped ??
                      allowed.find((id) => id === read("service")) ??
                      allowed[0],
                    projectSlug: client.slug,
                    prio: read("priority") as Priority,
                  });
                show(null);
                select("Abiertas");
              }}
            >
              {!scoped && !current && allowed.length > 1 && (
                <label>
                  Servicio
                  <select
                    className={s.input}
                    name="service"
                    defaultValue={
                      allowed.includes("contenidos") ? "contenidos" : allowed[0]
                    }
                  >
                    {allowed.map((id) => (
                      <option key={id} value={id}>
                        {serviceLabel(id)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Título
                <input
                  className={s.input}
                  name="title"
                  defaultValue={current?.title}
                  required
                  maxLength={180}
                  pattern=".*\S.*"
                />
              </label>
              <label>
                Responsable
                <input
                  className={s.input}
                  name="owner"
                  required
                  maxLength={120}
                  pattern=".*\S.*"
                  defaultValue={current?.owner || sharedActor()}
                />
              </label>
              <label>
                Fecha límite
                <input
                  className={s.input}
                  name="due"
                  type="date"
                  required
                  defaultValue={current?.due || today}
                />
              </label>
              {!current && (
                <label>
                  Prioridad
                  <select
                    className={s.input}
                    name="priority"
                    defaultValue="Media"
                  >
                    <option>Alta</option>
                    <option>Media</option>
                    <option>Baja</option>
                  </select>
                </label>
              )}
              <label>
                Descripción
                <textarea
                  className={s.input}
                  name="desc"
                  maxLength={6000}
                  rows={3}
                  defaultValue={current?.desc}
                />
              </label>
            </form>
          </OSModal>
        )}
      </section>
    </div>
  );
}
