import Link from "next/link";
import { inAxisPreview } from "../../lib/content-workspace/axis-preview";
import type { AuthContext } from "../../lib/auth/authorize";
import { accountOverview } from "../../lib/content-workspace/overview";
import { V2Chrome } from "./components/v2-chrome";
import { OSKpiTile, PageHead, OSEmptyState, buttonClass } from "./os/ui";
import s from "./os/os.module.css";
import d from "./os/screens/director-update.module.css";
import c from "./shared-list.module.css";
type View = "clientes" | "command-center" | "mis-tareas" | "aprobaciones";
const titles = {
  clientes: "Clientes",
  "command-center": "Inicio",
  "mis-tareas": "Mis tareas",
  aprobaciones: "Aprobaciones",
};
export async function SharedList({
  ctx,
  view = "clientes",
  query = "",
}: {
  ctx: AuthContext;
  view?: View;
  query?: string;
}) {
  const accounts = await accountOverview(ctx).catch(() => null);
  const admin = ctx.memberships.some(
    (m) => m.organizationSlug === "avans" && m.role === "admin",
  );
  const actor = ctx.name || ctx.email;
  const zone = "America/Argentina/Buenos_Aires";
  const now = new Date();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(
    now,
  );
  const home = view === "command-center";
  const portfolio = view === "clientes";
  const tasks = (accounts ?? [])
    .flatMap((a) =>
      a.tasks.map((t) => ({
        t,
        name: a.name,
        href:
          "/v2/clientes/" + a.slug + "/tareas?task=" + encodeURIComponent(t.id),
      })),
    )
    .sort((a, b) => String(a.t.due).localeCompare(String(b.t.due)));
  const matches = (s?: string) =>
    !!s &&
    [actor, ctx.email].some(
      (n) => s.trim().toLowerCase() === n.trim().toLowerCase(),
    );
  const mine = tasks.filter(({ t }) => matches(t.owner) || matches(t.approver));
  const approvals = tasks.filter(
    ({ t }) =>
      t.status === "En aprobación" ||
      /revisión|aprobación/i.test(t.workflow?.stage ?? ""),
  );
  const attention = tasks.filter(
    (row) =>
      row.t.blocked ||
      approvals.includes(row) ||
      (/^\d{4}-\d{2}-\d{2}$/.test(row.t.due) && row.t.due < today),
  );
  const list = view === "aprobaciones" ? approvals : mine;
  const visible = (accounts ?? []).filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const renderTask = ({ t, name, href }: (typeof tasks)[number]) => (
    <Link key={href} className={d.homeAlert} href={href}>
      <span
        className={d.homeAlertDot}
        data-tone={t.blocked || t.due < today ? "error" : "peach"}
      />
      <span className={d.homeAlertMain}>
        <strong>{t.title}</strong>
        <span>
          {name} · {t.blocked ? "Bloqueada" : t.status} · {t.owner}
        </span>
      </span>
      <span className={s.cellSub}>{t.due}</span>
    </Link>
  );
  return (
    <V2Chrome active={view} title={titles[view]} legacy={false}>
      <div className={s.page}>
        <PageHead
          rotulo={home ? "Mi espacio" : "Operaciones"}
          title={home ? "Buen día, " + actor.split(/[ @]/)[0] : titles[view]}
          description={
            home
              ? now.toLocaleDateString("es-AR", {
                  timeZone: zone,
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })
              : undefined
          }
          actions={
            portfolio ? (
              <form className={c.form} role="search" action="/v2/clientes">
                <input
                  type="search"
                  aria-label="Buscar cliente"
                  placeholder="Buscar cliente"
                  name="q"
                  defaultValue={query}
                />
                <button className={buttonClass("secondary", true)}>
                  Buscar
                </button>
              </form>
            ) : (
              <Link
                className={buttonClass("primary", true)}
                href="/v2/clientes"
              >
                Ver clientes
              </Link>
            )
          }
        />
        {portfolio && admin && (
          <div className={s.actions}>
            <Link
              className={buttonClass("secondary", true)}
              href="/v2/prueba-ficha"
            >
              Probar ficha con Claude
            </Link>
            <Link className={buttonClass("primary", true)} href="/v2/prueba-ficha/estrategia">Probar estrategia con Taller Nube</Link>
            {inAxisPreview() && accounts?.some(a=>a.name.trim().toLowerCase()==="aca") && (
              <Link className={buttonClass("secondary",true)} href="/v2/clientes/aca-prueba-ejes?view=plan#plan-contenidos">Probar ejes de ACA</Link>
            )}
          </div>
        )}
        {!accounts ? (
          <p role="alert">
            No pudimos consultar las cuentas y las tareas. Volvé a intentar.
          </p>
        ) : (
          <>
            {home && (
              <section
                className={s.kpis + " " + d.personalSummary}
                aria-label="Resumen personal"
              >
                <OSKpiTile
                  scope="Tu trabajo"
                  value={mine.length}
                  label="tareas pendientes"
                  detail={tasks.length + " abiertas en el equipo"}
                  href="/v2/mis-tareas"
                />
                <OSKpiTile
                  scope="Tu atención"
                  value={attention.length}
                  label="alertas y temas"
                  detail={approvals.length + " en revisión"}
                  href="#atencion"
                />
                <OSKpiTile
                  scope="Tu cartera"
                  value={accounts.length}
                  label="clientes"
                  detail="Cuentas con acceso"
                  href="/v2/clientes"
                />
              </section>
            )}
            <div className={home ? d.homeGrid : c.stack}>
              {!portfolio && (
                <section className={s.surface + " " + d.homePanel}>
                  <div className={s.cardHead}>
                    <h2>
                      {view === "aprobaciones"
                        ? "Para revisar"
                        : "Tareas pendientes"}
                    </h2>
                    {home && (
                      <Link className={s.link} href="/v2/mis-tareas">
                        Ver todas
                      </Link>
                    )}
                  </div>
                  {list.length ? (
                    <div className={d.homeList}>
                      {(home ? list.slice(0, 7) : list).map(renderTask)}
                    </div>
                  ) : (
                    <OSEmptyState
                      icon="chispa"
                      title={
                        view === "aprobaciones"
                          ? "Sin aprobaciones pendientes"
                          : "No tenés tareas pendientes"
                      }
                    >
                      Las tareas de las cuentas se actualizan al guardar los
                      cambios.
                    </OSEmptyState>
                  )}
                </section>
              )}
              {home && (
                <section
                  className={s.surface + " " + d.homePanel}
                  id="atencion"
                >
                  <div className={s.cardHead}>
                    <h2>Requiere atención</h2>
                    <Link className={s.link} href="/v2/aprobaciones">
                      Aprobaciones
                    </Link>
                  </div>
                  {attention.length ? (
                    <div className={d.homeList}>
                      {attention.map(renderTask)}
                    </div>
                  ) : (
                    <OSEmptyState icon="chispa" title="Sin alertas">
                      Acá vas a ver vencimientos, bloqueos y revisiones
                      pendientes.
                    </OSEmptyState>
                  )}
                </section>
              )}
              {(portfolio || home) && (
                <section className={s.surface + " " + d.homePanel}>
                  <div className={s.cardHead}>
                    <h2>
                      {home ? "Clientes asignados" : "Cartera de clientes"}
                    </h2>
                    {home ? (
                      <Link className={s.link} href="/v2/clientes">
                        Ver cartera
                      </Link>
                    ) : (
                      <span>{visible.length} cuentas</span>
                    )}
                  </div>
                  <div className={d.homeList}>
                    {(home ? visible.slice(0, 8) : visible).map((a) => {
                      const url = "/v2/clientes/" + a.slug;
                      return (
                        <div className={c.row} key={a.id}>
                          <Link
                            className={d.homeClient}
                            href={url}
                            prefetch={false}
                          >
                            <span
                              className={d.homeClientMark}
                              aria-hidden="true"
                            >
                              {a.name.slice(0, 2).toUpperCase()}
                            </span>
                            <span className={d.homeClientMain}>
                              <strong>{a.name}</strong>
                              <small>
                                {a.tasks.length === 1
                                  ? "1 tarea abierta"
                                  : a.tasks.length + " tareas abiertas"}
                              </small>
                            </span>
                          </Link>
                          <div className={c.actions}>
                            {!home && (
                              <>
                                <Link className={s.link} href={url + "/tareas"}>
                                  Tareas
                                </Link>
                                {a.manage && (
                                  <Link
                                    className={s.link}
                                    href={url + "?view=ficha"}
                                  >
                                    Ficha
                                  </Link>
                                )}
                              </>
                            )}
                            {a.contentActive&&<Link
                              className={s.link}
                              href={url + "/contenido?fecha=" + today}
                            >
                              Contenidos
                            </Link>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {!visible.length && (
                    <p className={s.cardBody}>
                      {query
                        ? "No encontramos clientes con ese nombre."
                        : "Todavía no hay clientes disponibles para tu usuario."}
                    </p>
                  )}
                </section>
              )}
              {portfolio && admin && (
                <section className={s.surface + " " + d.homePanel} aria-labelledby="new-client-title">
                  <div className={s.cardHead}>
                    <h2 id="new-client-title">Nuevo cliente</h2>
                  </div>
                  <div className={s.cardBody}>
                    <form
                      className={c.form}
                      method="post"
                      action="/api/content-workspace"
                    >
                      <input
                        name="name"
                        aria-label="Nombre del cliente"
                        placeholder="Nombre de la cuenta"
                        required
                        minLength={2}
                        maxLength={100}
                      />
                      <button className={buttonClass("primary")}>
                        Crear cliente
                      </button>
                    </form>
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </div>
    </V2Chrome>
  );
}
