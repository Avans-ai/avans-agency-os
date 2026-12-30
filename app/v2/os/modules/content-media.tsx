"use client";

/* La carga de originales y el envío a validación son acciones independientes. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Image as Photo, Pencil, Upload, Video } from "lucide-react";
import type { OsClient } from "../os-data";
import type { ModuleRecord } from "./types";
import {sharedOpen,sharedHasOriginals} from "../shared-cache";
import {listOriginals,attachOriginals} from "./original-upload";
import { ChannelLogo } from "./channel-logo";
import { formatShape, pieceChannels, pieceFormats } from "./content-channels";
import { SketchControls, useSketchEditor, type SketchOptions } from "./content-piece-wireframe";
import { SketchCanvas } from "./sketch-canvas";
import { safeContentUrl } from "./content-workflow";
import m from "./content-media.module.css";

type Props = {
  client: OsClient;
  record: ModuleRecord;
  channel: string;
  format: string;
  copy: string;
  editor: SketchOptions;
  thumb?: string | null;
  canUpload: boolean;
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

async function checkFile(file: File, allowVideo: boolean, shared:boolean) {
  if(shared&&(file.type==="video/webm"||file.type==="image/gif"))throw Error(allowVideo?"Usá JPG, PNG, WebP o MP4.":"Usá imágenes JPG, PNG o WebP.");
  const video = MOVIES.includes(file.type);
  if (!IMAGES.includes(file.type) && !(video && allowVideo)) {
    throw new Error(allowVideo ? "Elegí una imagen JPG, PNG, GIF, WebP o un video MP4 o WebM." : "Elegí imágenes JPG, PNG, GIF o WebP.");
  }
  const max = video ? shared?20:100 : 15;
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

function allowTypes(format:string,images:string[],shared:boolean){
  return (["video","story"].includes(formatShape(format))?[...images,...(shared?["video/mp4"]:MOVIES)]:images).join(",");
}

function Gallery({ client, record, channel, format, copy, editor, thumb, canUpload, scope }: Props & { scope: string }) {
  const [media, setMedia] = useState(new Map<number, Media>());
  const shared=sharedOpen();
  const images=shared?IMAGES.filter(t=>t!=="image/gif"):IMAGES;
  const accept=allowTypes(format,images,shared);
  const [retry,setRetry]=useState(0);
  const [unavailable,setUnavailable]=useState(false);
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
  const sketch=useSketchEditor(record, channel, format, copy, editor);
  const wire=sketch.shown;
  const [editing, setEditing]=useState(false);
  const canvas=useRef<HTMLDivElement>(null);
  const focusTitle=useRef(false);
  const count = Math.max(wire.frames.length, ...Array.from(media.keys(), (n) => n + 1));
  const index = Math.min(position, count - 1);
  const frame = wire.frames[index];
  const original = media.get(index);
  const artwork = original?.url || (index === 0 ? thumb : null);
  const showArt = Boolean(artwork && (!frame || (preferArt ?? (Boolean(original)&&!editing&&!sketch.dirty))));
  const showTools = !showArt && !!frame && (editing || sketch.dirty || (!sketch.editable && !!sketch.saved));
  function beginEditing() {
    if (!sketch.editable || showArt) return;
    setPreferArt(false);
    setEditing(true);
  }
  function editHere() {
    focusTitle.current=true;
    setPreferArt(false);
    setEditing(true);
  }
  useLayoutEffect(()=>{
    if (focusTitle.current && editing && !showArt) {
      focusTitle.current=false;
      canvas.current?.querySelector("textarea")?.focus();
    }
  },[editing,showArt]);
  const showUpload = !original&&canUpload&&(!artwork||record.source!=="demo");
  const inRecord=!!channel&&!!format&&pieceChannels(v).includes(channel)&&pieceFormats(v)[channel]===format;
  const canPick=canUpload&&Boolean(channel&&format)&&(!shared||inRecord);
  const maxFiles = shape === "carousel" ? (channel === "LinkedIn" ? 20 : 10) : wire.frames.length;
  const canAdd = canPick && index < maxFiles;

  function display(files: Map<number, File>) {
    if (!mounted.current) return;
    const result = new Map<number, Media>();
    files.forEach((file, key) => result.set(key, { url: URL.createObjectURL(file), video: MOVIES.includes(file.type) }));
    setMedia(result);
  }

  useEffect(() => {
    mounted.current = true;
    let current = true;
    const load=async()=>{
      try{
        if(shared){
          const next=inRecord&&sharedHasOriginals(client.slug)?await listOriginals(client.slug,{channel,format,piece:record.id}):new Map<number,Media>();
          if(current)setMedia(next);
        }else{
          const files=await originals(scope);
          if(current)display(files);
        }
        if(current)setUnavailable(false);
      }catch{
        if(current)setUnavailable(true);
      }finally{if(current)setBusy(false);}
    };
    void load();
    return ()=>{mounted.current=false;current=false;};
  },[scope,client.slug,record.id,channel,format,shared,inRecord,retry]);
  useEffect(()=>()=>media.forEach(item=>{if(item.url.startsWith("blob:"))URL.revokeObjectURL(item.url);}),[media]);
  useEffect(() => {
    const rail = strip.current;
    const selected = rail?.children.item(index) as HTMLElement | null;
    if (rail && selected) rail.scrollLeft = selected.offsetLeft - (rail.clientWidth - selected.offsetWidth) / 2;
  }, [index]);

  async function addFiles(files: File[]) {
    if (!files.length || !canAdd || busy || unavailable) return;
    if (index + files.length > maxFiles) {
      setError(`Desde esta posición podés subir hasta ${maxFiles - index} archivo(s).`);
      return;
    }
    if (files.some((_, i) => media.has(index + i)) && !window.confirm("¿Reemplazar los originales de las posiciones seleccionadas?")) return;
    setError("");
    setBusy(true);
    try {
      for (const file of files) await checkFile(file, allowVideo,shared);
      if (!mounted.current) return;
      if(shared){
        const target={channel,format,piece:record.id};
        await attachOriginals(client.slug,target,index,files);
        if(!mounted.current)return;
        try{setMedia(await listOriginals(client.slug,target));}catch{setUnavailable(true);}
      }else{
        display(await originals(scope,{start:index,files}));
      }
      setPreferArt(true);
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof DOMException||reason instanceof TypeError) ? reason.message : shared?"Revisá la conexión y volvé a intentar.":"Revisá el espacio disponible en el navegador.");
    } finally {
      setBusy(false);
    }
  }

  return <article className={m.mock} aria-label={`Vista previa en ${channel || "canal a definir"}`}>
    <header><ChannelLogo channel={channel} size={18} decorative /><strong>{client.name}</strong><small>{format || "Sin formato"}</small></header>
    <section className={m.preview} aria-label={showArt?"Archivo original":"Boceto preliminar"} aria-busy={sketch.busy}>
      <div className={m.canvas} ref={canvas} onFocus={beginEditing} data-sketch={!showArt&&!!frame} data-aspect={wire.aspect}>
        {showArt && artwork ? original?.video
          ? <video key={artwork} src={artwork} controls playsInline preload="metadata" aria-label={`Video de ${v.titulo}`} />
          : <img src={artwork} alt={`Pieza de ${v.titulo} · ${index + 1}`} />
          : frame ? <SketchCanvas key={frame.id} frame={frame} index={index} total={wire.frames.length} aspect={wire.aspect}
            disabled={sketch.busy} onEdit={sketch.editable?patch=>sketch.patchFrame(index,patch):undefined}/> : null}
      </div>
      {count > 1 ? <div className={m.nav}>
        <button type="button" aria-label="Lámina anterior" disabled={index === 0} onClick={() => setPosition(index - 1)}><ChevronLeft size={18} /></button>
        <div className={m.strip} ref={strip}>
          {Array.from({ length: count }, (_, i) => {
            const item = editing && !showArt && wire.frames[i] ? undefined : media.get(i);
            const image = item?.url || (i === 0 && (!editing || showArt) ? thumb : null);
            return <button type="button" key={i} aria-label={`Ver lámina ${i + 1}`} aria-pressed={index === i} onClick={() => setPosition(i)}>
              {item?.video ? <Video size={15} /> : image ? <img src={image} alt="" /> : wire.frames[i] ? <SketchCanvas frame={wire.frames[i]} index={i} total={wire.frames.length} aspect={wire.aspect} thumbnail/> : <span aria-hidden><Photo size={15}/></span>}
            </button>;
          })}
        </div>
        <button type="button" aria-label="Lámina siguiente" disabled={index === count - 1} onClick={() => setPosition(index + 1)}><ChevronRight size={18} /></button>
      </div> : null}
      <div className={m.tools}>
        <div className={m.switch}>
          <button type="button" aria-pressed={!showArt} disabled={!frame} onClick={() => setPreferArt(false)}>Boceto</button>
          <button type="button" aria-pressed={Boolean(showArt)} disabled={!artwork&&(!canAdd||busy||unavailable)} title={showUpload?"Subir original para esta lámina":"Ver original"} onClick={()=>{
            if(canAdd&&!busy&&!unavailable&&(!artwork||showUpload))upload.current?.click();
            else if(artwork)setPreferArt(true);
          }}>{!original && artwork && record.source === "demo" ? "Ejemplo" : "Original"}</button>
        </div>
      </div>
      {showTools ? <SketchControls editor={sketch} index={index} onClose={()=>setEditing(false)}/>
        : sketch.editable&&frame&&<button type="button" className={m.upload} disabled={sketch.busy} onClick={editHere}>
          <Pencil size={14} aria-hidden/>{sketch.dirty?"Continuar edición del boceto":"Editar boceto"}
        </button>}
      {sketch.dirty&&!frame&&<small className={m.note}>Boceto sin guardar. Volvé a una lámina con boceto para continuar.</small>}
    </section>
    {canAdd ? <>
      <input ref={upload} type="file" hidden aria-label="Archivos originales" accept={accept} multiple={maxFiles > 1} disabled={busy||unavailable}
        onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ""; void addFiles(files); }} />
      <button type="button" className={m.upload} disabled={busy||unavailable} onClick={() => upload.current?.click()} title={maxFiles > 1 ? `Uno o varios archivos a partir de la posición ${index + 1}` : undefined}><Upload size={15} />{busy ? "Cargando…" : original ? "Reemplazar original" : "Subir original"}</button>
    </> : null}
    {unavailable?<small role="alert" className={m.error}>No se pudieron abrir los originales.
      <button type="button" disabled={busy} onClick={()=>{setBusy(true);setRetry(n=>n+1);}}>Reintentar</button>
    </small>:canAdd||original?<small className={m.note}>{shared?
      (original?"Original guardado · Acceso interno":count>1?"Subí una o varias imágenes desde la lámina "+(index+1):"Archivo privado del equipo"):"Originales solo en este navegador"}</small>:null}
    {error ? <small role="alert" className={m.error}>{error}</small> : null}
    {safeContentUrl(v.archivoDiseno) ? <a href={v.archivoDiseno} target="_blank" rel="noreferrer">Abrir pieza {v.version || ""}<ExternalLink size={13} /></a> : null}
  </article>;
}
