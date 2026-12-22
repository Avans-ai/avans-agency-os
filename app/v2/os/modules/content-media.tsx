"use client";

/* El original local sirve para previsualizar en este dispositivo. No reemplaza al
 * archivo de Diseño que se entrega a revisión ni cambia el estado de la pieza. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Image as Photo, Pencil, Upload, Video } from "lucide-react";
import type { OsClient } from "../os-data";
import type { ModuleRecord } from "./types";
import { ChannelLogo } from "./channel-logo";
import { formatShape } from "./content-channels";
import { baseWireframe, wireframeFor } from "./content-wireframe";
import { safeContentUrl } from "./content-workflow";
import m from "./content-media.module.css";

type Props = {
  client: OsClient;
  record: ModuleRecord;
  channel: string;
  format: string;
  copy: string;
  thumb?: string | null;
  canUpload: boolean;
  onEditWireframe?: () => void;
};
type Media = { url: string; video: boolean };
const IMAGES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MOVIES = ["video/mp4", "video/webm"];

// Guardar los blobs, nunca URL temporales ni base64 en localStorage.
// Cada selección se confirma en una sola transacción, incluso con varias láminas.
function originals(scope: string, changes?: { start: number; files: File[] }): Promise<Map<number, File>> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("avans-os:preview:content-media", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("originals");
    request.onerror = request.onblocked = () => reject(new Error("Almacenamiento no disponible"));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("originals", changes ? "readwrite" : "readonly");
      const store = tx.objectStore("originals");
      const read = store.get(scope);
      let next = new Map<number, File>();
      read.onsuccess = () => {
        if (read.result instanceof Map) next = read.result;
        if (changes) {
          changes.files.forEach((file, i) => next.set(changes.start + i, file));
          store.put(next, scope);
        }
      };
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

async function checkFile(file: File, allowVideo: boolean) {
  const video = MOVIES.includes(file.type);
  if (!IMAGES.includes(file.type) && !(video && allowVideo)) {
    throw new Error(allowVideo ? "Elegí una imagen JPG, PNG, GIF, WebP o un video MP4 o WebM." : "Elegí imágenes JPG, PNG, GIF o WebP.");
  }
  const max = video ? 100 : 15;
  if (!file.size || file.size > max * 1024 * 1024) throw new Error(`Archivo vacío o mayor a ${max} MB.`);
  const url = URL.createObjectURL(file);
  try {
    if (video) {
      await new Promise<void>((resolve, reject) => {
        const element = document.createElement("video");
        element.preload = "metadata";
        element.onloadedmetadata = () => element.videoWidth ? resolve() : reject();
        element.onerror = () => reject();
        element.src = url;
      });
    } else {
      const image = new Image();
      image.src = url;
      await image.decode();
    }
  } catch {
    throw new Error("No se pudo abrir el archivo. Revisá su formato.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ContentMedia(props: Props) {
  const { client, record, channel, format } = props;
  const scope = JSON.stringify([client.slug, record.id, channel, format]);
  if (record.client !== client.slug) return null;
  return <Gallery key={scope} {...props} scope={scope} />;
}

function Gallery({ client, record, channel, format, copy, thumb, canUpload, onEditWireframe, scope }: Props & { scope: string }) {
  const [media, setMedia] = useState(new Map<number, Media>());
  const [position, setPosition] = useState(0);
  const [preferArt, setPreferArt] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const upload = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const v = record.values;
  const shape = formatShape(format);
  const allowVideo = shape === "video" || shape === "story";
  const saved = wireframeFor(v, channel, format);
  const wire = saved?.frames.length && saved.shape === shape && saved.channel === channel
    ? saved : baseWireframe({ values: { ...v, copy }, channel, format, visual: {}, at: record.updatedAt, by: record.user });
  const count = Math.max(wire.frames.length, ...Array.from(media.keys(), (n) => n + 1));
  const index = Math.min(position, count - 1);
  const frame = wire.frames[index];
  const original = media.get(index);
  const artwork = original?.url || (index === 0 ? thumb : null);
  const showArt = Boolean(artwork && (!frame || (preferArt ?? Boolean(original))));
  const maxFiles = shape === "carousel" ? (channel === "LinkedIn" ? 20 : 10) : wire.frames.length;
  const canAdd = canUpload && Boolean(channel && format) && index < maxFiles;

  function display(files: Map<number, File>) {
    if (!mounted.current) return;
    const result = new Map<number, Media>();
    files.forEach((file, key) => result.set(key, { url: URL.createObjectURL(file), video: MOVIES.includes(file.type) }));
    setMedia(result);
  }

  useEffect(() => {
    mounted.current = true;
    let current = true;
    originals(scope).then((files) => {
      if (current) display(files);
    }).catch(() => {
      if (current) setError("No se pudieron leer los originales de este navegador.");
    }).finally(() => { if (current) setBusy(false); });
    return () => { mounted.current = false; current = false; };
  }, [scope]);
  useEffect(() => () => media.forEach((item) => URL.revokeObjectURL(item.url)), [media]);
  useEffect(() => {
    const rail = strip.current;
    const selected = rail?.children.item(index) as HTMLElement | null;
    if (rail && selected) rail.scrollLeft = selected.offsetLeft - (rail.clientWidth - selected.offsetWidth) / 2;
  }, [index]);

  async function addFiles(files: File[]) {
    if (!files.length || !canAdd || busy) return;
    if (index + files.length > maxFiles) {
      setError(`Desde esta posición podés subir hasta ${maxFiles - index} archivo(s).`);
      return;
    }
    if (files.some((_, i) => media.has(index + i)) && !window.confirm("¿Reemplazar los originales locales de las posiciones seleccionadas?")) return;
    setError("");
    setBusy(true);
    try {
      for (const file of files) await checkFile(file, allowVideo);
      if (!mounted.current) return;
      const updated = await originals(scope, { start: index, files });
      display(updated);
      setPreferArt(true);
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof DOMException) ? reason.message : "No se pudo guardar. Revisá el espacio disponible en el navegador.");
    } finally {
      setBusy(false);
    }
  }

  return <article className={m.mock} aria-label={`Vista previa en ${channel || "canal a definir"}`}>
    <header><ChannelLogo channel={channel} size={18} decorative /><strong>{client.name}</strong><small>{format || "Sin formato"}</small></header>
    <div className={m.canvas} data-aspect={wire.aspect}>
      {showArt && artwork ? original?.video
        ? <video key={artwork} src={artwork} controls playsInline preload="metadata" aria-label={`Video de ${v.titulo}`} />
        : <img src={artwork} alt={`Pieza de ${v.titulo} · ${index + 1}`} />
        : frame ? <div className={m.wire}>
          <div className={m.visual} title={frame.visual}>
            {artwork && !original?.video ? <img src={artwork} alt={`Referencia de ${v.titulo}`} /> : wire.provider==="anthropic" && frame.visual ? <div className={m.visualGuide}>{shape==="video"?<Video size={22}/>:<Photo size={22}/>}<small>{frame.visual}</small></div> : shape === "video" ? <Video size={32} strokeWidth={1.25} /> : <Photo size={32} strokeWidth={1.25} />}
            {frame.duration ? <span>{frame.duration}</span> : null}
          </div>
          <strong title={frame.title}>{frame.title}</strong>
          <span title={frame.text}>{frame.text}</span>
        </div> : null}
    </div>
    {count > 1 ? <div className={m.nav}>
      <button type="button" aria-label="Lámina anterior" disabled={index === 0} onClick={() => setPosition(index - 1)}><ChevronLeft size={18} /></button>
      <div className={m.strip} ref={strip}>
        {Array.from({ length: count }, (_, i) => {
          const item = media.get(i);
          const image = item?.url || (i === 0 ? thumb : null);
          return <button type="button" key={i} aria-label={`Ver lámina ${i + 1}`} aria-pressed={index === i} onClick={() => setPosition(i)}>
            {item?.video ? <Video size={15} /> : image ? <img src={image} alt="" /> : <span aria-hidden><Photo size={15}/></span>}
          </button>;
        })}
      </div>
      <button type="button" aria-label="Lámina siguiente" disabled={index === count - 1} onClick={() => setPosition(index + 1)}><ChevronRight size={18} /></button>
    </div> : null}
    <div className={m.tools}>
      <div className={m.switch}>
        <button type="button" aria-pressed={!showArt} disabled={!frame} onClick={() => setPreferArt(false)}>Boceto</button>
        <button type="button" aria-pressed={Boolean(showArt)} disabled={!artwork} onClick={() => setPreferArt(true)}>{!original && artwork && record.source === "demo" ? "Ejemplo" : "Original"}</button>
      </div>
      {onEditWireframe ? <button type="button" aria-label="Editar boceto" title="Editar boceto" onClick={onEditWireframe}><Pencil size={15} /></button> : null}
    </div>
    {canAdd ? <>
      <input ref={upload} type="file" hidden aria-label="Archivos originales" accept={(allowVideo ? [...IMAGES, ...MOVIES] : IMAGES).join(",")} multiple={maxFiles > 1} disabled={busy}
        onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ""; void addFiles(files); }} />
      <button type="button" className={m.upload} disabled={busy} onClick={() => upload.current?.click()} title={maxFiles > 1 ? `Uno o varios archivos a partir de la posición ${index + 1}` : undefined}><Upload size={15} />{busy ? "Cargando…" : original ? "Reemplazar original" : "Subir original"}</button>
    </> : null}
    {canAdd || original ? <small className={m.note}>Originales solo en este navegador</small> : null}
    {error ? <small role="alert" className={m.error}>{error}</small> : null}
    {safeContentUrl(v.archivoDiseno) ? <a href={v.archivoDiseno} target="_blank" rel="noreferrer">Abrir pieza {v.version || ""}<ExternalLink size={13} /></a> : null}
  </article>;
}
