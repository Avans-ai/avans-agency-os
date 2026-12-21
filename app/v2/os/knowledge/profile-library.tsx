"use client";
import {sharedOpen} from "../shared-cache";
import {extractSource} from "./intake/extraction";
import {extractPdf} from "./intake/pdf-browser";
import Image from "next/image";
import { useEffect, useState } from "react";
import { FileText, ImageIcon, Link2, Film, Download } from "lucide-react";
import type { OsClient } from "../os-data";
import { serviceCatalog } from "../os-data";
import { useOsStore } from "../os-store";
import { OSSidePanel } from "../overlays";
import { buttonClass } from "../ui";
import { useKnowledge } from "./use-knowledge";
import { sourceVisible, contentHash } from "./sources";
import { type KnowledgeSource, newId } from "./types";
import { ExternalLink } from "./shared-ui";
import { createMaterialSource, httpUrl, materialCategories, materialOf, saveMaterial, type BrandMaterial } from "./profile-model";
import { getProfileFile, listProfileFiles, putProfileFile, removeProfileFile, validateProfileFile, type StoredClientFile } from "./profile-files";
import m from "./knowledge.module.css";
import p from "./profile.module.css";

export function ProfileChecks({ label, options, value, onChange }: { label: string; options: { id: string; label: string }[]; value: string[]; onChange: (ids: string[]) => void }) {
  return <fieldset className={p.checks}><legend>{label}</legend>{options.length ? options.map(option => <label key={option.id}><input type="checkbox" checked={value.includes(option.id)} onChange={e => onChange(e.target.checked ? [...value, option.id] : value.filter(id => id !== option.id))} />{option.label}</label>) : <small>Sin registros disponibles.</small>}</fieldset>;
}
export function MaterialPreview({ source }: { source: KnowledgeSource }) {
  const material = materialOf(source);
  const [local, setLocal] = useState("");
  const localFileId = material.file?.id;
  const isImage = /image\/(png|jpeg|webp|gif)/.test(material.file?.type || source.mimeType || "") || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(source.externalUrl);
  useEffect(() => {
    let alive = true, url = "";
    if (isImage && localFileId) getProfileFile(source.clientSlug, localFileId, material.file?.storage ?? "local").then(blob => { if (alive && blob) { url = URL.createObjectURL(blob); setLocal(url); } }).catch(() => undefined);
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [source.clientSlug, localFileId, material.file?.storage, isImage]);
  const url = local || (isImage ? httpUrl(source.externalUrl) : null);
  return <div className={p.preview}>{url ? <Image src={url} alt={source.title} width={400} height={240} unoptimized /> : material.category === "Videos" ? <Film size={36} /> : material.category === "Fotografías" || material.category === "Logos" ? <ImageIcon size={36} /> : material.kind === "URL" ? <Link2 size={34} /> : <FileText size={36} />}</div>;
}
function cloudFileSource(clientSlug: string, file: StoredClientFile): KnowledgeSource {
  const category = materialCategories.includes(file.category as BrandMaterial["category"]) ? file.category as BrandMaterial["category"] : "Otros";
  return {
    id: `cloud-${file.id}`,
    clientSlug,
    type: "document",
    title: file.title,
    provider: "manual",
    externalUrl: "",
    mimeType: file.mimeType,
    occurredAt: file.uploadedAt,
    importedAt: file.uploadedAt,
    importedBy: file.uploadedBy || "Equipo",
    contentHash: "",
    status: "processed",
    rawText: "",
    metadata: { brandMaterial: {
      category, kind: "Archivo", description: file.description, folder: file.folder,
      productIds: [], serviceIds: [],
      file: { id: file.id, name: file.fileName, type: file.mimeType, size: file.size, storage: "cloud" },
    } },
    version: 1,
    owner: file.uploadedBy || "Equipo",
    lastSyncedAt: "",
    error: "",
    impactedModules: [],
    validationStatus: "Validado",
    evidence: "",
    notes: "",
    demo: false,
    visibility: "team",
  };
}
export function ProfileLibrary({ client }: { client: OsClient }) {
  const { k, editable, context } = useKnowledge(client);
  const { notify } = useOsStore();
  const [category, setCategory] = useState("Todas"), [folder, setFolder] = useState("Todas"), [query, setQuery] = useState("");
  const [editing, setEditing] = useState<KnowledgeSource | null>(null);
  const [cloudFiles, setCloudFiles] = useState<StoredClientFile[]>([]);
  const [cloudError, setCloudError] = useState("");
  useEffect(() => {
    let alive = true;
    listProfileFiles(client.slug)
      .then(files => { if (alive) { setCloudFiles(files); setCloudError(""); } })
      .catch(error => { if (alive) setCloudError(error instanceof Error ? error.message : "No se pudo consultar el repositorio compartido."); });
    return () => { alive = false; };
  }, [client.slug]);
  const cloudSources = cloudFiles.map(file => k.sources.find(source=>materialOf(source).file?.storage==="cloud"&&materialOf(source).file?.id===file.id)??cloudFileSource(client.slug, file));
  const cloudIds = new Set(cloudFiles.map(file => file.id));
  const localSources = k.sources.filter(source => sourceVisible(source, editable) && !(materialOf(source).file?.storage === "cloud" && cloudIds.has(materialOf(source).file!.id)));
  const sources = [...cloudSources, ...localSources];
  const folders = [...new Set(sources.map(s => materialOf(s).folder?.trim()).filter((value): value is string => !!value))].sort((a, b) => a.localeCompare(b, "es"));
  const filtered = sources.filter(s => {
    const material = materialOf(s), matchesFolder = folder === "Todas" || (folder === "Sin carpeta" ? !material.folder : material.folder === folder);
    return matchesFolder && (category === "Todas" || material.category === category) && `${s.title} ${material.description} ${material.folder || ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());
  });
  // Qué está realmente disponible: archivo recuperable en este navegador, enlace externo o solo metadatos.
  const [available, setAvailable] = useState<Record<string, boolean>>({});
  const fileKeys = sources.map(source => {
    const file = materialOf(source).file;
    return file ? `${file.id}:${file.storage ?? "local"}` : "";
  }).filter(Boolean).join("|");
  useEffect(() => {
    let alive = true;
    const refs = fileKeys.split("|").filter(Boolean).map(value => {
      const [id, storage] = value.split(":");
      return { id, storage: storage === "cloud" ? "cloud" as const : "local" as const };
    });
    Promise.all(refs.map(async ({ id, storage }) => {
      if (storage === "cloud") return [id, true] as const;
      return getProfileFile(client.slug, id, storage).then(blob => [id, Boolean(blob)] as const).catch(() => [id, false] as const);
    })).then(entries => { if (alive) setAvailable(Object.fromEntries(entries)); });
    return () => { alive = false; };
  }, [client.slug, fileKeys]);
  function storage(source: KnowledgeSource) {
    const file = materialOf(source).file;
    if (file?.storage === "cloud") return { label: "Archivo en la cuenta · compartido con el equipo", tone: "stored" };
    if (file) return available[file.id] === undefined ? { label: "Verificando archivo…", tone: "pending" } : available[file.id] ? { label: "Archivo guardado · recuperable en este navegador", tone: "stored" } : { label: "Archivo no disponible en este navegador", tone: "missing" };
    if (source.externalUrl) return { label: "Enlace externo", tone: "link" };
    return { label: "Solo metadatos (sin archivo)", tone: "meta" };
  }
  async function download(source: KnowledgeSource) {
    try {
      const file = materialOf(source).file;
      if (!file) return;
      const blob = await getProfileFile(client.slug, file.id, file.storage ?? "local");
      if (!blob) throw new Error("El archivo no está en este navegador. Adjuntalo nuevamente desde Editar material.");
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { notify(error instanceof Error ? error.message : "No se pudo descargar", "error"); }
  }
  return <section className={p.root} aria-label="Archivos de la cuenta">
    <div className={p.head}><div><h3>Archivos de la cuenta</h3><p>{sources.length} recursos</p></div>{editable && <button className={buttonClass("primary")} onClick={() => setEditing(createMaterialSource(client.slug, context()))}>Agregar archivo</button>}</div>
    <label className={m.field}><span>Buscar archivo</span><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Nombre, descripción o carpeta" /></label>
    <div className={p.fields}>
      <label className={m.field}><span>Categoría</span><select value={category} onChange={e => setCategory(e.target.value)}><option>Todas</option>{materialCategories.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className={m.field}><span>Carpeta</span><select value={folder} onChange={e => setFolder(e.target.value)}><option>Todas</option><option>Sin carpeta</option>{folders.map(value => <option key={value}>{value}</option>)}</select></label>
    </div>
    <div className={p.grid}>{filtered.map(source => { const material = materialOf(source); return <article className={p.card} key={source.id} aria-label={source.title}>
      <MaterialPreview source={source} /><div className={p.body}><div className={p.meta}><span>{material.category}</span><span>· {material.kind}</span><span>· {material.folder || "Sin carpeta"}</span>{source.demo && <span>· DEMO</span>}</div><span className={p.storage} data-tone={storage(source).tone}>{storage(source).label}</span><h4>{source.title || "Sin título"}</h4><p>{material.description || "Sin descripción"}</p><div className={p.meta}><span>{source.validationStatus}</span><span>· {source.owner || "Sin responsable"}</span><span>· {(source.occurredAt || source.importedAt).slice(0, 10)}</span></div>
      <div className={p.actions}>{material.productIds.map(id => <span className={p.tag} key={id}>{k.discovery.offerings.find(o => o.id === id)?.name || "Producto pendiente de revisión"}</span>)}{material.serviceIds.map(id => <span className={p.tag} key={id}>{serviceCatalog.find(s => s.id === id)?.label}</span>)}</div>
      <div className={p.actions}>{source.externalUrl && <ExternalLink url={source.externalUrl} label="Abrir enlace" />}{material.file && <button className={buttonClass("secondary", true)} onClick={() => download(source)}><Download size={14} /> Descargar</button>}{editable && material.file?.storage !== "cloud" && <button className={buttonClass("secondary", true)} onClick={() => setEditing(source)}>Editar material</button>}</div></div>
    </article>; })}</div>
    {!filtered.length && <div className={p.empty}>No hay materiales en esta categoría. Agregá archivos, enlaces o texto y vinculalos a los productos que los utilizan.</div>}
    {cloudError ? <p className={m.error} role="status">No se pudo actualizar el repositorio compartido: {cloudError}</p> : null}
    {sharedOpen()?<p className={m.muted}>Los originales se guardan en la biblioteca privada de la cuenta. Podés elegir los textos extraídos en la ficha antes de solicitar propuestas.</p>:<details className={m.muted}><summary>Dónde se guardan los archivos</summary><p>Los archivos locales se recuperan en este navegador. Los archivos compartidos se identifican en cada ficha.</p></details>}
    {editing && <MaterialEditor client={client} source={editing} onClose={() => setEditing(null)} onSaved={() => listProfileFiles(client.slug).then(setCloudFiles).catch(() => undefined)} />}
  </section>;
}
function MaterialEditor({ client, source, onClose, onSaved }: { client: OsClient; source: KnowledgeSource; onClose: () => void; onSaved: () => void }) {
  const {notify}=useOsStore();
  const { k, mutate } = useKnowledge(client), [revision] = useState(k.revision);
  const [draft, setDraft] = useState(source), [material, setMaterial] = useState(materialOf(source));
  const [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const update = (patch: Partial<KnowledgeSource>) => setDraft(value => ({ ...value, ...patch }));
  async function save() {
    setError(""); setBusy(true); let uploadedId = ""; let uploadedStorage: "local" | "cloud" = "local";
    try {
      let next = draft, asset = material;
      if (file && material.kind === "Archivo") {
        validateProfileFile(file);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
        uploadedId = newId();
        const meta = await putProfileFile(client.slug, uploadedId, file, {
          title: next.title,
          category: asset.category,
          folder: asset.folder,
          description: asset.description,
        });
        uploadedStorage = meta.storage;
        asset = { ...asset, file: { id: uploadedId, ...meta } };
        next = { ...next, contentHash: hash, mimeType: file.type, rawText:"" };
        if(sharedOpen()&&/\.(pdf|docx|pptx|xlsx|csv|txt|md)$/i.test(file.name)){
          try{
            const result=await extractSource(next.id,file,bytes,extractPdf);
            next={...next,rawText:result.rawText};
          }catch{
            notify("El archivo se cargó sin texto extraíble. Podés pegar el texto en el cuestionario para usarlo en la ficha.","error");
          }
        }
      } else if (material.kind === "Texto") next = { ...next, contentHash: await contentHash(next.rawText) };
      // Validate inside mutate against latest canonical state. A stale editor never overwrites another tab.
      const ok = mutate((state, ctx) => saveMaterial(state, next, asset, ctx), revision);
      if (!ok) { if (uploadedId) await removeProfileFile(client.slug, uploadedId, asset.file?.storage ?? "local"); setError("No se guardó. Revisá el aviso y volvé a abrir el material si los datos cambiaron."); return; }
      onSaved();
      onClose();
    } catch (error) {
      if (uploadedId) await removeProfileFile(client.slug, uploadedId, uploadedStorage).catch(() => undefined);
      setError(error instanceof Error ? error.message : "No se pudo guardar el material.");
    } finally { setBusy(false); }
  }
  return <OSSidePanel label="Ficha de material" heading={<h3>Ficha de material</h3>} onClose={() => { if (!busy) onClose(); }} wide footer={<button disabled={busy} className={buttonClass("primary")} onClick={save}>{busy ? "Guardando…" : "Guardar material"}</button>} persistentFooter>
    <div className={p.fields}><label className={`${m.field} ${p.full}`}><span>Nombre del material *</span><input value={draft.title} onChange={e => update({ title: e.target.value })} /></label>
    <label className={m.field}><span>Categoría</span><select aria-label="Categoría" value={material.category} onChange={e => setMaterial({ ...material, category: e.target.value as BrandMaterial["category"] })}>{materialCategories.map(c => <option key={c}>{c}</option>)}</select></label>
    <label className={m.field}><span>Tipo de material</span><select aria-label="Tipo de material" value={material.kind} onChange={e => setMaterial({ ...material, kind: e.target.value as BrandMaterial["kind"] })}>{["Archivo", "URL", "Texto"].map(c => <option key={c}>{c}</option>)}</select></label>
    {material.kind === "Archivo" && <label className={`${m.field} ${p.full}`}><span>Adjuntar archivo</span><input type="file" onChange={e => setFile(e.target.files?.[0] ?? null)} /><small>{material.file ? `Guardado: ${material.file.name}` : "Hasta 20 MB. En producción se guarda en la cuenta; en preview, en este navegador."}</small></label>}
    <label className={`${m.field} ${p.full}`}><span>{material.kind === "URL" ? "URL del material *" : "URL de origen (opcional)"}</span><input type="url" value={draft.externalUrl} onChange={e => update({ externalUrl: e.target.value })} placeholder="https://" /></label>
    {material.kind === "Texto" && <label className={`${m.field} ${p.full}`}><span>Texto del material *</span><textarea value={draft.rawText} onChange={e => update({ rawText: e.target.value })} /></label>}
    <label className={`${m.field} ${p.full}`}><span>Descripción</span><textarea value={material.description} onChange={e => setMaterial({ ...material, description: e.target.value })} /></label>
    <label className={`${m.field} ${p.full}`}><span>Carpeta (opcional)</span><input value={material.folder || ""} onChange={e => setMaterial({ ...material, folder: e.target.value.slice(0, 80) })} placeholder="Ej. Marca, Campañas 2026, Catálogos" /></label>
    <label className={m.field}><span>Fecha del material</span><input type="date" value={draft.occurredAt.slice(0, 10)} onChange={e => update({ occurredAt: e.target.value })} /></label><label className={m.field}><span>Responsable del material</span><input value={draft.owner} onChange={e => update({ owner: e.target.value })} /></label>
    <label className={m.field}><span>Estado del material</span><select aria-label="Estado del material" value={draft.validationStatus} onChange={e => update({ validationStatus: e.target.value as KnowledgeSource["validationStatus"] })}>{["Borrador", "Requiere revisión", "Validado"].map(c => <option key={c}>{c}</option>)}</select></label><label className={m.field}><span>Visibilidad</span><select aria-label="Visibilidad" value={draft.visibility} onChange={e => update({ visibility: e.target.value as KnowledgeSource["visibility"] })}><option value="team">Equipo</option><option value="managers">PM y Administración</option></select></label>
    <div className={p.full}><ProfileChecks label="Productos relacionados" value={material.productIds} options={k.discovery.offerings.map(o => ({ id: o.id, label: o.name }))} onChange={ids => setMaterial({ ...material, productIds: ids })} /><ProfileChecks label="Servicios que utilizan el material" value={material.serviceIds} options={serviceCatalog.map(s => ({ id: s.id, label: s.label }))} onChange={ids => setMaterial({ ...material, serviceIds: ids as BrandMaterial["serviceIds"] })} /></div></div>
    {error && <p role="alert" className={m.error}>{error}</p>}
  </OSSidePanel>;
}
