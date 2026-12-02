"use client";
import Image from "next/image";
import { useState } from "react";
import Link from "next/link";
import { Package } from "lucide-react";
import { serviceCatalog, type OsClient } from "../os-data";
import { OSSidePanel } from "../overlays";
import { buttonClass } from "../ui";
import { useKnowledge } from "./use-knowledge";
import { newId } from "./types";
import type { Offering } from "../discovery/model";
import { putEntity } from "../discovery/model";
import type { EditableRecord } from "../discovery/schema";
import { discoveryOf, replaceDiscovery } from "./state";
import { sourceVisible, newSource, contentHash } from "./sources";
import { extractSource } from "./intake/extraction";
import { putProfileFile, removeProfileFile } from "./profile-files";
import { useOsStore } from "../os-store";
import { ExternalLink } from "./shared-ui";
import { ProfileChecks, MaterialPreview } from "./profile-library";
import { httpUrl, materialOf, newOffering, offeringProfile, saveOffering, type OfferingProfile } from "./profile-model";
import p from "./profile.module.css";
import m from "./knowledge.module.css";
import type { CatalogCandidate } from "../../../../lib/catalog/extract";

export function ProfileProducts({ client }: { client: OsClient }) {
  const { k, editable } = useKnowledge(client);
  const [query, setQuery] = useState(""), [editing, setEditing] = useState<Offering | null>(null), [importing, setImporting] = useState(false), [importingUrl, setImportingUrl] = useState(false);
  const products = k.discovery.offerings.filter(o => o.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  return <section className={p.root} aria-label="Productos y servicios del cliente"><div className={p.head}><div><h3>Productos y servicios</h3><p>Oferta del Discovery · carga manual o importación de catálogos</p></div><div className={p.actions}>{editable && <><button className={buttonClass("secondary")} onClick={() => setImporting(true)}>Importar CSV / Excel</button><button className={buttonClass("secondary")} onClick={() => setImportingUrl(true)}>Importar desde URL</button><button className={buttonClass("primary")} onClick={() => setEditing(newOffering(newId()))}>Crear producto o servicio</button></>}</div></div>
    <label className={m.field}><span>Buscar producto</span><input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
    <div className={p.grid}>{products.map(o => { const profile = offeringProfile(o), sources = k.sources.filter(s => sourceVisible(s, editable) && (o.sourceIds.includes(s.id) || materialOf(s).productIds.includes(o.id))); const segments = k.discovery.targetSegments.filter(s => s.offeringIds.includes(o.id)); const photo = sources.find(s => ["Fotografías", "Logos"].includes(materialOf(s).category)); const imageUrl = httpUrl(o.image); return <article key={o.id} className={p.card} aria-label={o.name}>{photo ? <MaterialPreview source={photo} /> : <div className={p.preview}>{imageUrl ? <Image src={imageUrl} alt={o.name} width={400} height={240} unoptimized /> : <><Package size={34} /><span>{o.type}</span></>}</div>}<div className={p.body}><div className={p.meta}>{profile.category || "Sin categoría"} · {o.status}{o.demo ? " · DEMO" : ""}</div><h4>{o.name}</h4><p>{o.description || "Sin descripción"}</p><span className={p.meta}>{k.discovery.businessUnits.find(u => u.id === o.businessUnitId)?.name || "Sin unidad de negocio"}</span>
      {profile.benefits && <p><strong>Beneficios:</strong> {profile.benefits}</p>}{o.differentiators && <p><strong>Diferenciales:</strong> {o.differentiators}</p>}{profile.audience && <p><strong>Público:</strong> {profile.audience}</p>}
      <div className={p.actions}>{profile.icpIds.map(id => <span className={p.tag} key={id}>{[...k.discovery.b2bIcps, ...k.discovery.b2cIcps].find(i => i.id === id)?.name || "ICP pendiente"}</span>)}{segments.map(s => <span className={p.tag} key={s.id}>{s.name}</span>)}{profile.serviceIds.map(id => <span key={id} className={p.tag}>{serviceCatalog.find(s => s.id === id)?.label}</span>)}</div>
      <details><summary>{sources.length} materiales y fuentes</summary>{sources.map(s => <p key={s.id}>{s.title} · {materialOf(s).category} {s.externalUrl && <ExternalLink url={s.externalUrl} label="Abrir" />}</p>)}{o.catalog && <p><ExternalLink url={o.catalog} label="Catálogo o brochure" /></p>}<Link href={`/v2/clientes/${client.slug}?view=documentos`}>Ver en Archivos y documentos</Link></details>
      {profile.externalId && <span className={p.meta}>{profile.externalProvider} · ID {profile.externalId}{profile.variantId ? ` · Variante ${profile.variantId}` : ""} · Sin sincronización</span>}
      {editable && <button className={buttonClass("secondary", true)} onClick={() => setEditing(o)}>Editar producto</button>}</div></article>; })}</div>
    {!products.length && <div className={p.empty}>Creá la ficha de un producto o servicio y vinculá sus materiales. Los registros se comparten con el Discovery.</div>}
    {importing && <CatalogImportPanel client={client} onClose={() => setImporting(false)} />}
    {importingUrl && <CatalogUrlImportPanel client={client} onClose={() => setImportingUrl(false)} />}
    {editing && <ProductEditor client={client} offering={editing} onClose={() => setEditing(null)} />}
  </section>;
}
function parseCsvRows(input: string) {
  const text = input.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i += 1; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell.trim()); cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell.trim()); cell = "";
      if (row.some(value => value)) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(value => value)) rows.push(row);
  return rows;
}
function parseXlsxRows(input: string) {
  const lines = input.split(/\r?\n/).filter(line => line.trim());
  const start = lines.findIndex(line => /^Hoja 1$/i.test(line.trim()));
  const firstSheet = start >= 0 ? lines.slice(start + 1) : lines;
  const end = firstSheet.findIndex(line => /^Hoja \d+$/i.test(line.trim()));
  const selected = end >= 0 ? firstSheet.slice(0, end) : firstSheet;
  return selected.map(line => line.split(" | ").map(value => value.trim())).filter(row => row.some(Boolean));
}
function findHeader(headers: string[], pattern: RegExp) {
  return headers.findIndex(header => pattern.test(header.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()));
}
function CatalogColumn({ label, value, headers, onChange }: { label: string; value: number; headers: string[]; onChange: (next: number) => void }) {
  return <label className={m.field}><span>{label}</span><select value={String(value)} onChange={event => onChange(Number(event.target.value))}><option value="-1">No importar</option>{headers.map((header, index) => <option value={index} key={index}>{header || `Columna ${index + 1}`}</option>)}</select></label>;
}

function CatalogImportPanel({ client, onClose }: { client: OsClient; onClose: () => void }) {
  const { k, mutate, editable } = useKnowledge(client);
  const { notify } = useOsStore();
  const [file, setFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [nameColumn, setNameColumn] = useState(0);
  const [descriptionColumn, setDescriptionColumn] = useState(-1);
  const [typeColumn, setTypeColumn] = useState(-1);
  const [categoryColumn, setCategoryColumn] = useState(-1);
  const [catalogColumn, setCatalogColumn] = useState(-1);
  const [unitId, setUnitId] = useState(k.discovery.businessUnits[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const headers = rows[0] ?? [];
  const dataRows = rows.slice(1);
  async function readFile(nextFile: File) {
    setError(""); setRows([]); setRawText(""); setFile(null);
    try {
      const bytes = new Uint8Array(await nextFile.arrayBuffer());
      const extracted = await extractSource(newId(), nextFile, bytes);
      const extension = nextFile.name.split(".").pop()?.toLowerCase();
      const table = extension === "csv" ? parseCsvRows(extracted.rawText) : parseXlsxRows(extracted.rawText);
      if (table.length < 2 || !table[0].length) throw new Error("La planilla necesita una fila de encabezados y al menos un producto.");
      const nextHeaders = table[0];
      setNameColumn(Math.max(0, findHeader(nextHeaders, /producto|servicio|nombre|articulo|item|title/)));
      setDescriptionColumn(findHeader(nextHeaders, /descripcion|detalle/));
      setTypeColumn(findHeader(nextHeaders, /tipo|type/));
      setCategoryColumn(findHeader(nextHeaders, /categoria|category/));
      setCatalogColumn(findHeader(nextHeaders, /catalogo|url|link/));
      setRows(table); setRawText(extracted.rawText); setFile(nextFile);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo leer el archivo."); }
  }
  function cell(row: string[], column: number) { return column >= 0 ? (row[column] ?? "").trim() : ""; }
  async function importRows() {
    if (!file || !rows.length || !editable) return;
    setBusy(true); setError("");
    let fileId = "";
    let fileStorage: "local" | "cloud" = "local";
    try {
      const seen = new Set(k.discovery.offerings.map(item => item.name.trim().toLocaleLowerCase()));
      const accepted = dataRows.map(row => ({
        name: cell(row, nameColumn),
        description: cell(row, descriptionColumn),
        type: /servicio/i.test(cell(row, typeColumn)) ? "Servicio" as const : "Producto" as const,
        category: cell(row, categoryColumn),
        catalog: cell(row, catalogColumn),
      })).filter(row => {
        const normalized = row.name.toLocaleLowerCase();
        if (!normalized || seen.has(normalized)) return false;
        seen.add(normalized);
        return true;
      });
      if (!accepted.length) throw new Error("No hay nuevos productos para importar. Revisá la columna de nombre o los duplicados.");
      const createdIds = accepted.map(() => newId());
      const sourceId = newId();
      const digest = await contentHash(rawText);
      fileId = newId();
      const meta = await putProfileFile(client.slug, fileId, file, {
        title: `Catálogo importado · ${file.name}`,
        category: "Catálogos",
        folder: "Catálogos",
        description: "Catálogo importado desde CSV/XLSX",
      });
      fileStorage = meta.storage;
      const ok = mutate((state, ctx) => {
        const source = {
          ...newSource(client.slug, ctx),
          id: sourceId,
          type: "catalog" as const,
          title: `Catálogo importado · ${file.name}`,
          rawText,
          contentHash: digest,
          mimeType: file.type,
          status: "processed" as const,
          validationStatus: "Borrador" as const,
          notes: "Importación de catálogo CSV/XLSX. Revisar y completar las fichas antes de validarlas.",
          metadata: {
            fileName: file.name,
            extension: file.name.split(".").pop()?.toLowerCase() ?? "",
            size: file.size,
            brandMaterial: {
              category: "Catálogos" as const,
              kind: "Archivo" as const,
              description: "Catálogo importado desde CSV/XLSX",
              folder: "Catálogos",
              productIds: createdIds,
              serviceIds: [],
              file: { id: fileId, name: meta.name, type: meta.type, size: meta.size },
            },
          },
        };
        const next = { ...state, sources: [...state.sources.filter(item => item.id !== sourceId), source] };
        let discovery = discoveryOf(next);
        accepted.forEach((row, index) => {
          const base = newOffering(createdIds[index]);
          const offering: Offering = {
            ...base,
            name: row.name,
            type: row.type,
            businessUnitId: unitId,
            description: row.description,
            catalog: row.catalog,
            sourceIds: [sourceId],
            status: "Borrador",
            profile: { ...offeringProfile(base), category: row.category },
            notes: `Importado desde ${file.name}. Completar los datos faltantes antes de validar.`,
            evidence: `Catálogo original: ${file.name}`,
            updatedAt: ctx.at,
            updatedBy: ctx.actor,
          };
          discovery = putEntity(discovery, "offerings", offering as unknown as EditableRecord);
        });
        return replaceDiscovery(next, discovery, ctx);
      }, k.revision);
      if (!ok) { await removeProfileFile(client.slug, fileId, fileStorage); fileId = ""; throw new Error("No se guardó la importación. Revisá el aviso y volvé a intentar."); }
      notify(`${accepted.length} fichas importadas como borrador. Completá los datos faltantes antes de validarlas.`);
      onClose();
    } catch (reason) {
      if (fileId) await removeProfileFile(client.slug, fileId, fileStorage).catch(() => undefined);
      setError(reason instanceof Error ? reason.message : "No se pudo importar el catálogo.");
    } finally { setBusy(false); }
  }
  return <OSSidePanel label="Importar catálogo" heading={<h3>Importar catálogo de productos y servicios</h3>} onClose={() => { if (!busy) onClose(); }} wide footer={<button disabled={!file || !editable || busy} className={buttonClass("primary")} onClick={importRows}>{busy ? "Importando…" : `Importar ${dataRows.length} filas`}</button>} persistentFooter>
    <p className={m.muted}>Cargá un CSV o Excel (.xlsx), revisá las columnas y generá fichas en borrador. Los datos originales quedan vinculados al catálogo importado.</p>
    <label className={m.field}><span>Archivo CSV o Excel</span><input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={event => { const next = event.target.files?.[0]; if (next) void readFile(next); }} /></label>
    {headers.length ? <>
      <div className={p.fields}>
        <CatalogColumn label="Columna de nombre *" value={nameColumn} headers={headers} onChange={setNameColumn} />
        <CatalogColumn label="Descripción" value={descriptionColumn} headers={headers} onChange={setDescriptionColumn} />
        <CatalogColumn label="Tipo" value={typeColumn} headers={headers} onChange={setTypeColumn} />
        <CatalogColumn label="Categoría" value={categoryColumn} headers={headers} onChange={setCategoryColumn} />
        <CatalogColumn label="URL del catálogo" value={catalogColumn} headers={headers} onChange={setCatalogColumn} />
      </div>
      <label className={m.field}><span>Unidad de negocio para los productos importados</span><select value={unitId} onChange={event => setUnitId(event.target.value)}><option value="">Sin asignar</option>{k.discovery.businessUnits.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
      <p className={m.muted}>Vista previa · {dataRows.length} filas detectadas</p>
      <div className={p.grid}>{dataRows.slice(0, 5).map((row, index) => <article className={p.card} key={index}><div className={p.body}><strong>{cell(row, nameColumn) || "Sin nombre"}</strong><p>{cell(row, descriptionColumn) || "Sin descripción"}</p><span className={p.meta}>{cell(row, typeColumn) || "Producto"} · {cell(row, categoryColumn) || "Sin categoría"}</span></div></article>)}</div>
      <p className={m.muted}>Se omiten nombres vacíos y duplicados. Los registros se crean como borradores; el sistema no inventa los campos que falten. En esta preview, el archivo se guarda en este navegador y no se sincroniza entre usuarios.</p>
    </> : null}
    {error && <p className={m.error} role="alert">{error}</p>}
  </OSSidePanel>;
}

function CatalogUrlImportPanel({ client, onClose }: { client: OsClient; onClose: () => void }) {
  const { k, mutate, editable } = useKnowledge(client);
  const { notify } = useOsStore();
  const [url, setUrl] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [items, setItems] = useState<CatalogCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [unitId, setUnitId] = useState(k.discovery.businessUnits[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function analyze() {
    setError("");
    setItems([]);
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("Ingresá una URL HTTPS pública.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "URL inválida.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/catalog-extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ url: parsed.href, clientSlug: client.slug }),
      });
      const payload = await response.json() as { sourceUrl?: string; items?: CatalogCandidate[]; warnings?: string[]; message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message || payload.error || "No se pudo leer el catálogo.");
      if (!Array.isArray(payload.items) || !payload.items.length) throw new Error("La URL no devolvió productos o servicios reconocibles.");
      setSourceUrl(payload.sourceUrl || parsed.href);
      setItems(payload.items);
      setWarnings(payload.warnings || []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo leer el catálogo.");
    } finally {
      setBusy(false);
    }
  }

  async function importItems() {
    if (!editable || !items.length) return;
    setSaving(true);
    setError("");
    try {
      const seen = new Set(k.discovery.offerings.map(item => item.name.trim().toLocaleLowerCase()));
      const accepted = items.filter(item => {
        const normalized = item.name.trim().toLocaleLowerCase();
        if (!normalized || seen.has(normalized)) return false;
        seen.add(normalized);
        return true;
      });
      if (!accepted.length) throw new Error("No hay productos nuevos. Los nombres detectados ya existen en esta cuenta.");
      const sourceId = newId();
      const createdIds = accepted.map(() => newId());
      const rawText = JSON.stringify({ sourceUrl, items: accepted }, null, 2);
      const digest = await contentHash(rawText);
      const ok = mutate((state, ctx) => {
        const source = {
          ...newSource(client.slug, ctx),
          id: sourceId,
          type: "catalog" as const,
          title: `Catálogo importado · ${new URL(sourceUrl).hostname}`,
          externalUrl: sourceUrl,
          rawText,
          contentHash: digest,
          status: "processed" as const,
          validationStatus: "Borrador" as const,
          notes: "Catálogo leído desde una URL pública. Revisar y completar cada ficha antes de validarla.",
          metadata: {
            brandMaterial: {
              category: "Catálogos" as const,
              kind: "URL" as const,
              description: `${accepted.length} registros detectados desde la fuente`,
              folder: "Catálogos",
              productIds: createdIds,
              serviceIds: [],
            },
          },
        };
        const next = { ...state, sources: [...state.sources.filter(item => item.id !== sourceId), source] };
        let discovery = discoveryOf(next);
        accepted.forEach((row, index) => {
          const base = newOffering(createdIds[index]);
          const offering: Offering = {
            ...base,
            name: row.name,
            type: row.type,
            businessUnitId: unitId,
            description: row.description,
            catalog: row.catalog || sourceUrl,
            sourceIds: [sourceId],
            status: "Borrador",
            profile: { ...offeringProfile(base), category: row.category },
            notes: `Importado desde ${sourceUrl}. Completar los datos faltantes antes de validar.`,
            evidence: `Fuente de catálogo: ${sourceUrl}`,
            updatedAt: ctx.at,
            updatedBy: ctx.actor,
          };
          discovery = putEntity(discovery, "offerings", offering as unknown as EditableRecord);
        });
        return replaceDiscovery(next, discovery, ctx);
      }, k.revision);
      if (!ok) throw new Error("No se guardó la importación. Revisá el aviso y volvé a intentar.");
      notify(`${accepted.length} fichas importadas como borrador. Revisá los datos antes de validarlas.`);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo importar el catálogo.");
    } finally {
      setSaving(false);
    }
  }

  return <OSSidePanel
    label="Importar catálogo desde URL"
    heading={<h3>Leer productos o servicios desde una URL</h3>}
    onClose={() => { if (!busy && !saving) onClose(); }}
    wide
    footer={<button disabled={!items.length || !editable || busy || saving} className={buttonClass("primary")} onClick={importItems}>{saving ? "Importando…" : `Importar ${items.length} registros`}</button>}
    persistentFooter
  >
    <p className={m.muted}>Admite feeds CSV/JSON/XML y páginas HTTPS que publiquen datos estructurados Schema.org (Product o Service). La lectura no inicia sesión en el sitio de origen ni envía credenciales.</p>
    <label className={m.field}><span>URL pública del catálogo</span><input type="url" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://empresa.com/catalogo" /></label>
    <div className={p.actions}><button className={buttonClass("secondary")} disabled={busy || !url.trim()} onClick={analyze}>{busy ? "Leyendo catálogo…" : "Leer URL"}</button></div>
    {items.length ? <>
      <p className={m.muted}>{items.length} registros detectados en {sourceUrl}</p>
      {warnings.map((warning, index) => <p className={m.muted} key={index}>{warning}</p>)}
      <label className={m.field}><span>Unidad de negocio para los registros</span><select value={unitId} onChange={event => setUnitId(event.target.value)}><option value="">Sin asignar</option>{k.discovery.businessUnits.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
      <div className={p.grid}>{items.slice(0, 12).map((item, index) => <article className={p.card} key={`${item.name}-${index}`}><div className={p.body}><div className={p.meta}>{item.type} · {item.category || "Sin categoría"}</div><strong>{item.name}</strong><p>{item.description || "Sin descripción en la fuente"}</p>{item.catalog ? <span className={p.meta}>{item.catalog}</span> : null}</div></article>)}</div>
      {items.length > 12 ? <p className={m.muted}>Se muestran los primeros 12 registros de la vista previa.</p> : null}
    </> : null}
    {error ? <p className={m.error} role="alert">{error}</p> : null}
  </OSSidePanel>;
}

function ProductEditor({ client, offering, onClose }: { client: OsClient; offering: Offering; onClose: () => void }) {
  const { k, mutate, editable } = useKnowledge(client), [revision] = useState(k.revision);
  const [draft, setDraft] = useState(offering), [profile, setProfile] = useState(offeringProfile(offering));
  const [segments, setSegments] = useState(k.discovery.targetSegments.filter(s => s.offeringIds.includes(offering.id)).map(s => s.id));
  const [error, setError] = useState("");
  const sourceOptions = k.sources.filter(s => sourceVisible(s, editable)).map(s => ({ id: s.id, label: `${s.title} · ${materialOf(s).category}` }));
  function field(key: keyof Offering, label: string, long = false) { return <label className={m.field} key={key}><span>{label}</span>{long ? <textarea value={String(draft[key] || "")} onChange={e => setDraft({ ...draft, [key]: e.target.value })} /> : <input value={String(draft[key] || "")} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />}</label>; }
  function profileField(key: keyof OfferingProfile, label: string, long = false) { return <label className={m.field}><span>{label}</span>{long ? <textarea value={String(profile[key] || "")} onChange={e => setProfile({ ...profile, [key]: e.target.value })} /> : <input value={String(profile[key] || "")} onChange={e => setProfile({ ...profile, [key]: e.target.value })} />}</label>; }
  function save() { if (mutate((state, ctx) => saveOffering(state, { ...draft, profile }, segments, ctx), revision)) onClose(); else setError("No se guardó. Revisá el aviso y completá o corregí los datos indicados."); }
  return <OSSidePanel label="Ficha de producto" heading={<h3>Ficha de producto o servicio</h3>} onClose={onClose} wide footer={<button className={buttonClass("primary")} onClick={save}>Guardar producto</button>} persistentFooter>
    {field("name", "Nombre del producto *")}<div className={p.fields}><label className={m.field}><span>Tipo</span><select aria-label="Tipo" value={draft.type} onChange={e => setDraft({ ...draft, type: e.target.value })}><option>Producto</option><option>Servicio</option></select></label><label className={m.field}><span>Unidad de negocio</span><select aria-label="Unidad de negocio" value={draft.businessUnitId} onChange={e => setDraft({ ...draft, businessUnitId: e.target.value })}><option value="">Sin asignar</option>{k.discovery.businessUnits.map(u => <option value={u.id} key={u.id}>{u.name}</option>)}</select></label></div>
    {profileField("category", "Categoría del producto")}{field("description", "Descripción del producto", true)}{profileField("benefits", "Beneficios", true)}{field("differentiators", "Diferenciales", true)}{profileField("audience", "Público", true)}
    <details className={p.group}><summary>Detalle comercial y evidencia</summary>{field("includes", "Qué incluye", true)}{field("delivery", "Cómo se entrega")}{field("problem", "Problema que resuelve", true)}{field("reasonToBelieve", "Reason to believe / evidencia", true)}{field("strengths", "Fortalezas", true)}{field("evidence", "Evidencia y referencias", true)}{field("owner", "Responsable del producto")}{field("notes", "Notas", true)}<label className={m.field}><span>Estado del producto</span><select aria-label="Estado del producto" value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value as Offering["status"] })}><option>Borrador</option><option>Requiere revisión</option><option>Validado</option></select></label>{draft.demo && <label><input type="checkbox" checked={draft.demo} onChange={e => setDraft({ ...draft, demo: e.target.checked })} /> Registro de demostración</label>}</details>
    <details className={p.group} open><summary>Materiales, catálogo y fotografías</summary><ProfileChecks label="Materiales y fuentes del producto" options={sourceOptions} value={draft.sourceIds} onChange={ids => setDraft({ ...draft, sourceIds: ids })} />{field("catalog", "Catálogo o brochure (URL)")}{field("image", "Fotografía o referencia visual (URL)")}{field("materials", "Material comercial complementario", true)}</details>
    <details className={p.group}><summary>Segmentos, ICP y módulos de servicio</summary><ProfileChecks label="Segmentos del producto" options={k.discovery.targetSegments.map(s => ({ id: s.id, label: s.name }))} value={segments} onChange={setSegments} /><ProfileChecks label="ICP del producto" options={[...k.discovery.b2bIcps, ...k.discovery.b2cIcps].map(i => ({ id: i.id, label: i.name }))} value={profile.icpIds} onChange={ids => setProfile({ ...profile, icpIds: ids })} /><ProfileChecks label="Módulos que utilizan el producto" options={serviceCatalog.map(s => ({ id: s.id, label: s.label }))} value={profile.serviceIds} onChange={ids => setProfile({ ...profile, serviceIds: ids as OfferingProfile["serviceIds"] })} /></details>
    <details className={p.group}><summary>Referencia de e-commerce</summary><p className={m.muted}>Conservá los identificadores para vincular el producto sin duplicarlo cuando exista una conexión validada. No sincroniza datos.</p>{profileField("externalProvider", "Plataforma de origen")}{profileField("externalId", "Identificador externo")}{profileField("variantId", "Identificador de variante")}</details>
    {error && <p className={m.error} role="alert">{error}</p>}
  </OSSidePanel>;
}
