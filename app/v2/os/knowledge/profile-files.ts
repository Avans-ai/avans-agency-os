/** File bytes are stored in Supabase Storage when server auth is enabled.
 * In the unauthenticated design preview they remain in IndexedDB on this browser only. */
export const PROFILE_FILE_LIMIT = 20 * 1024 * 1024;
const databaseName = "avans-os-client-files-v1";
export type ProfileFileStorage = "local" | "cloud";
export type ProfileFileMetadata = { name: string; type: string; size: number; storage: ProfileFileStorage };
export type StoredClientFile = {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  category: string;
  folder: string;
  description: string;
  uploadedAt: string;
  uploadedBy: string;
  storage: "cloud";
};
export type ProfileFileUploadMetadata = {
  title?: string;
  category?: string;
  folder?: string;
  description?: string;
};
function key(clientSlug: string, id: string) {
  if (!clientSlug || !id || clientSlug.includes(":")) throw new Error("Referencia de archivo inválida");
  return `${clientSlug}:${id}`;
}
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("No se pudo abrir el almacenamiento local de archivos."));
    request.onblocked = () => reject(new Error("Cerrá las otras pestañas para habilitar los archivos locales."));
  });
}
export function validateProfileFile(file: Pick<File, "size" | "name" | "type">) {
  if (!file.size) throw new Error("El archivo está vacío.");
  if (file.size > PROFILE_FILE_LIMIT) throw new Error("El archivo supera el máximo de 20 MB.");
  if (/\.(html?|xhtml|svg|js|mjs|exe|sh|bat|cmd|com|jar)$/i.test(file.name) || /html|javascript|svg\+xml/i.test(file.type))
    throw new Error("Este formato no se admite como material. Usá una imagen, documento, audio o video.");
}
async function localPut(clientSlug: string, id: string, file: File): Promise<ProfileFileMetadata> {
  const fileKey = key(clientSlug, id), db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").put(file, fileKey);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(new Error("No se pudo guardar el archivo. Revisá el espacio del navegador."));
    });
    return { name: file.name, type: file.type, size: file.size, storage: "local" };
  } finally { db.close(); }
}
async function readLocal(clientSlug: string, id: string): Promise<Blob | null> {
  const fileKey = key(clientSlug, id), db = await openDatabase();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const request = db.transaction("files", "readonly").objectStore("files").get(fileKey);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = () => reject(new Error("No se pudo leer el archivo local."));
    });
  } finally { db.close(); }
}
async function removeLocal(clientSlug: string, id: string) {
  const fileKey = key(clientSlug, id), db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").delete(fileKey);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(new Error("No se pudo quitar el archivo local."));
    });
  } finally { db.close(); }
}
async function apiError(response: Response) {
  const payload = await response.json().catch(() => ({})) as { message?: string; error?: string };
  return new Error(payload.message || payload.error || "No se pudo completar la operación con el archivo.");
}
export async function putProfileFile(clientSlug: string, id: string, file: File, metadata: ProfileFileUploadMetadata = {}): Promise<ProfileFileMetadata> {
  validateProfileFile(file);
  const form = new FormData();
  form.set("clientSlug", clientSlug);
  form.set("id", id);
  form.set("title", metadata.title || file.name);
  form.set("category", metadata.category || "Otros");
  form.set("folder", metadata.folder || "");
  form.set("description", metadata.description || "");
  form.set("file", file);
  const response = await fetch("/api/client-files", { method: "POST", body: form, credentials: "same-origin" });
  if (response.status === 409) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    if (payload.error === "PREVIEW_LOCAL_ONLY") return localPut(clientSlug, id, file);
    throw new Error(payload.error || "No se pudo guardar el archivo.");
  }
  if (!response.ok) throw await apiError(response);
  const payload = await response.json() as { file: StoredClientFile };
  return { name: payload.file.fileName, type: payload.file.mimeType, size: payload.file.size, storage: "cloud" };
}
export async function listProfileFiles(clientSlug: string): Promise<StoredClientFile[]> {
  const response = await fetch(`/api/client-files?clientSlug=${encodeURIComponent(clientSlug)}`, { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw await apiError(response);
  const payload = await response.json() as { files?: StoredClientFile[] };
  return Array.isArray(payload.files) ? payload.files : [];
}
export async function getProfileFile(clientSlug: string, id: string, storage: ProfileFileStorage = "local"): Promise<Blob | null> {
  key(clientSlug, id);
  if (storage === "cloud") {
    const response = await fetch(`/api/client-files?clientSlug=${encodeURIComponent(clientSlug)}&fileId=${encodeURIComponent(id)}`, { credentials: "same-origin", cache: "no-store" });
    if (response.status === 404) return null;
    if (!response.ok) throw await apiError(response);
    return response.blob();
  }
  return readLocal(clientSlug, id);
}
export async function removeProfileFile(clientSlug: string, id: string, storage: ProfileFileStorage = "local") {
  key(clientSlug, id);
  if (storage === "cloud") {
    const response = await fetch("/api/client-files", {
      method: "DELETE",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientSlug, fileId: id }),
    });
    if (!response.ok) throw await apiError(response);
    return;
  }
  await removeLocal(clientSlug, id);
}
