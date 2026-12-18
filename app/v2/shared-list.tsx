import Link from "next/link";
import { workspaceAccounts } from "../../lib/content-workspace/access";
import type { AuthContext } from "../../lib/auth/authorize";
import { V2Chrome } from "./components/v2-chrome";
import s from "./shared-list.module.css";

export async function SharedList({ ctx }: { ctx: AuthContext }) {
  const accounts = await workspaceAccounts(ctx).catch(() => null);
  const admin = ctx.memberships.some(
    (m) => m.organizationSlug === "avans" && m.role === "admin",
  );
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());
  return (
    <V2Chrome active="clientes" title="Clientes" legacy={false}>
      <section className={s.page}>
        <header>
          <p>Avans OS · Contenidos</p>
          <h1>Operación mensual</h1>
        </header>
        {accounts === null ? (
          <p role="alert">
            No pudimos consultar las cuentas. Volvé a intentar.
          </p>
        ) : (
          <>
            {accounts.length ? (
              <ul>
                {accounts.map((a) => (
                  <li key={a.id}>
                    <Link
                      href={
                        "/v2/clientes/" + a.slug + "/contenido?fecha=" + date
                      }
                    >
                      <strong>{a.name}</strong>
                      <span>
                        {a.edit ? "Abrir contenidos" : "Ver contenidos"} →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Todavía no tenés cuentas disponibles para Contenidos.</p>
            )}
            {admin && (
              <form method="post" action="/api/content-workspace">
                <label>
                  Nuevo cliente
                  <input
                    name="name"
                    placeholder="Nombre de la cuenta"
                    required
                    minLength={2}
                    maxLength={100}
                  />
                </label>
                <button type="submit">Crear cuenta de contenidos</button>
              </form>
            )}
          </>
        )}
      </section>
    </V2Chrome>
  );
}
