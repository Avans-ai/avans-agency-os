type DirectoryEntry = { id: string; org: string; slug: string; name: string };
// La ruta pública del cliente no tiene por qué coincidir con su nombre.
// Solo se resuelve sobre el directorio autorizado que recibió el servidor.
export function identifyAca(
  entries: DirectoryEntry[],
  account: DirectoryEntry,
) {
  if (
    !account.id ||
    !account.org ||
    !account.slug ||
    account.name.trim().toLowerCase() !== "aca"
  )
    return null;
  const matches = entries.filter(
    (a) => a.org === account.org && a.name.trim().toLowerCase() === "aca",
  );
  if (
    matches.length !== 1 ||
    matches[0].id !== account.id ||
    matches[0].slug !== account.slug
  )
    return null;
  return { id: account.id, slug: account.slug, org: account.org };
}
