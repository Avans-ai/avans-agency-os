import Link from "next/link";
import { getAuthContext } from "../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import { buttonClass, LinkButton, OSEmptyState, OSInlineAlert, PageHead } from "../os/ui";
import s from "../os/os.module.css";
import layout from "../os/screens.module.css";

const pageSize = 50;

async function DirectoryRows({ page }: { page: number }) {
  const session = await getAuthContext();
  const membership = session?.memberships.find((item) => item.organizationSlug === "avans");
  if (!membership) {
    return <OSInlineAlert title="No pudimos verificar tu acceso a los clientes de Avans." />;
  }

  const db = await createSupabaseServerClient();
  const offset = (page - 1) * pageSize;
  const { data, error } = await db.from("clients")
    .select("id, name")
    .eq("organization_id", membership.organizationId)
    .order("name").order("id")
    .range(offset, offset + pageSize);
  if (error) return <OSInlineAlert title="No pudimos cargar tus clientes. Volvé a intentar." />;

  return (
    <>
      {data.length ? (
        <section className={s.surface} aria-label="Clientes disponibles">
          {data.slice(0, pageSize).map((client) => (
            <div className={layout.approvalRow} key={client.id}>
              <div className={layout.approvalMain}><strong>{client.name}</strong></div>
              <Link className={buttonClass("secondary", true)}
                href={`/v2/clientes/${client.id}/tareas`}
                aria-label={`Ver tareas de ${client.name}`}>
                Ver tareas
              </Link>
            </div>
          ))}
        </section>
      ) : <OSEmptyState title={page === 1 ? "Todavía no tenés clientes disponibles" : "Esta página está vacía"} />}
      {(page > 1 || data.length > pageSize) && (
        <nav aria-label="Páginas de clientes" className={s.actions}>
          {page > 1 && <LinkButton href={`/v2/clientes?page=${page - 1}`}>Anterior</LinkButton>}
          {data.length > pageSize && <LinkButton href={`/v2/clientes?page=${page + 1}`}>Siguiente</LinkButton>}
        </nav>
      )}
    </>
  );
}

export async function SharedClientsDirectory({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const raw = (await searchParams).page;
  const page = typeof raw === "string" && /^[1-9]\d{0,6}$/.test(raw) ? Number(raw) : 1;
  return (
    <main className={s.page}>
      <nav aria-label="Navegación"><LinkButton href="/v2" small>Volver al inicio</LinkButton></nav>
      <PageHead rotulo="Operaciones" title="Clientes" description="Abrí un cliente para consultar sus tareas compartidas." />
      <DirectoryRows page={page} />
    </main>
  );
}
