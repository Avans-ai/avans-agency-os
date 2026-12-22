"use client";

/* Boceto preliminar del contenido: estructura por formato (imagen + título + texto, láminas,
 * pantalla vertical o escenas). No es el diseño final. Se arma con la estructura base (sin IA) o
 * con la IA si el servidor la tiene configurada; siempre se edita y se guarda a mano. */
import { useState } from "react";
import { sharedOpen } from "../shared-cache";
import { useOsStore } from "../os-store";
import { previewActor } from "../preview-roles";
import { useUnsavedChanges } from "../navigation/back";
import { buttonClass } from "../ui";
import s from "../os.module.css";
import { SHAPE_LABEL, channelCopy, formatShape } from "./content-channels";
import { baseWireframe, wireframeFor, type Wireframe, type WireframeFrame } from "./content-wireframe";
import type { ModuleRecord } from "./types";
import type { AiRunEntry } from "./use-content-operations";
import type { ContentGuidelinesApi } from "./use-content-guidelines";
import type { useContentAi } from "./use-content-ai";
import o from "./content-ops.module.css";

const KIND_LABEL: Record<WireframeFrame["kind"], string> = { imagen: "Imagen", lamina: "Lámina", pantalla: "Pantalla", escena: "Escena" };

export function WireframeEditor({ record, preferred, channels, formats, editable, guidelines, ai, onSave, onLog, onDirty }: {
  record: ModuleRecord; preferred: string; channels: string[]; formats: Record<string, string>; editable: boolean; guidelines: ContentGuidelinesApi;
  ai: ReturnType<typeof useContentAi>; onSave: (wireframe: Wireframe, entry?: AiRunEntry) => unknown; onDirty:(dirty:boolean)=>void; onLog: (entry: AiRunEntry) => unknown;
}) {
  const { role } = useOsStore();
  const withFormat = channels.filter((channel) => formats[channel]);
  const [selection, setChannel] = useState<{ parent: string; name: string } | null>(null);
  const target = selection?.parent === preferred ? selection.name : preferred;
  const [draft, setLocal] = useState<Wireframe | null>(null);
  function setDraft(next:Wireframe|null){setLocal(next);onDirty(!!next)}
  const [aiEntry, setAiEntry] = useState<AiRunEntry | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useUnsavedChanges(`content-wireframe:${record.id}`, Boolean(draft));
  const channel = draft?.channel || (withFormat.includes(target) ? target : withFormat[0] || "");
  const format = formats[channel] || "";
  const saved = wireframeFor(record.values, channel, format);
  const shown = draft || saved || (editable&&channel&&format?baseWireframe({values:{...record.values,copy:channelCopy(record.values,channel)},channel,format,visual:{photoStyle:guidelines.values.photoStyle,designCriteria:guidelines.values.designCriteria},at:record.updatedAt,by:previewActor(role)}):null);
  const aiReady = Boolean(ai.status?.configured);

  function generateBase() {
    if (!channel || !format) { setError("Elegí un canal con formato."); return; }
    setError("");
    setAiEntry(undefined);
    setDraft(baseWireframe({ values: { ...record.values, copy: channelCopy(record.values, channel) }, channel, format, visual: { photoStyle: guidelines.values.photoStyle, designCriteria: guidelines.values.designCriteria }, at: new Date().toISOString(), by: previewActor(role) }));
  }
  async function generateAi() {
    if (!channel || !format) { setError("Elegí un canal con formato."); return; }
    setBusy(true); setError("");
    const actor = previewActor(role);
    try {
      const { result, meta } = await ai.wireframe(record, channel, format);
      const entry: AiRunEntry = { id: meta.runId, at: meta.at, actor, action: "wireframe", provider: meta.provider, model: meta.model, status: "ok", inputTokens: meta.usage?.inputTokens, outputTokens: meta.usage?.outputTokens, durationMs: meta.durationMs, loggedOnServer: meta.loggedOnServer };
      const shape = formatShape(format);
      setAiEntry(entry);
      setDraft({ channel, format, shape, aspect: shape === "story" || shape === "video" ? "9:16" : "4:5", frames: result.frames.map((frame, index) => ({ ...frame, id: `f${index + 1}`, ...(frame.duration ? { duration: frame.duration } : {}) })), source: "ia", generatedAt: meta.at, by: actor, notes: result.notes, provider: meta.provider, model: meta.model });
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "No se pudo generar el boceto.";
      setError(message);
      onLog({ id: `AI-${Date.now().toString(36)}`, at: new Date().toISOString(), actor, action: "wireframe", provider: ai.status?.provider || "", model: ai.status?.model || "", status: "error", note: message.slice(0, 200) });
    } finally { setBusy(false); }
  }
  function patchFrame(id: string, patch: Partial<WireframeFrame>) {
    const base = shown;
    if (!base) return;
    setDraft({ ...base, source: base.source === "ia" && draft ? base.source : "manual", frames: base.frames.map((frame) => frame.id === id ? { ...frame, ...patch } : frame) });
  }
  function save() {
    if (!draft) return;
    if (formats[draft.channel] !== draft.format || !channels.includes(draft.channel)) { setError("Se modificó el formato. Restauralo o descartá esta estructura."); return; }
    // Un wireframe de IA editado a mano conserva el registro de la IA que lo originó.
    if (onSave(draft, aiEntry)) { setDraft(null); setAiEntry(undefined); }
  }

  return <section className={o.card} aria-labelledby={`wireframe-${record.id}`}>
    <header className={o.cardHead}>
      <div><h3 id={`wireframe-${record.id}`}>Boceto preliminar</h3><p className={o.muted}>Editá el título y el texto sobre cada cuadro. Diseño recibe la versión guardada.</p></div>
      {withFormat.length > 1 ? <label className={o.inlineField}><span>Canal</span><select className={s.input} value={channel} disabled={Boolean(draft) || busy} onChange={(event) => setChannel({ parent: preferred, name: event.target.value })}>{withFormat.map((item) => <option key={item} value={item}>{item} · {formats[item]}</option>)}</select></label> : null}
    </header>
    {error ? <p role="alert" className={s.fieldError}>{error}</p> : null}
    {shown ? <>
      <p className={o.muted}>{shown.channel} · {shown.format} · {SHAPE_LABEL[shown.shape]} · {shown.aspect} · {shown.source === "ia" ? shown.provider==="anthropic"?"propuesto por Claude":"propuesto por IA" : shown.source === "base" ? "estructura base sin IA" : "editado a mano"}{draft ? " · sin guardar" : !saved ? " · vista previa" : ""}</p>
      <ol className={o.frames} data-shape={shown.shape} aria-label="Cuadros del boceto">{shown.frames.map((frame) => <li key={frame.id} className={o.frame} data-aspect={shown.aspect}>
        <div className={o.frameCanvas}><span>{KIND_LABEL[frame.kind]}{frame.duration ? ` · ${frame.duration}` : ""}</span>
        {editable?<><textarea aria-label="Título" placeholder="Título" disabled={busy} rows={2} maxLength={120} value={frame.title} onChange={e=>patchFrame(frame.id,{title:e.target.value})}/>
        <textarea aria-label="Texto" placeholder="Texto de la pieza" rows={4} disabled={busy} maxLength={400} value={frame.text} onChange={e=>patchFrame(frame.id,{text:e.target.value})}/></>:<><strong>{frame.title}</strong><small>{frame.text}</small></>}</div>
        {editable ? <div className={o.frameFields}>
          {frame.kind==="escena"&&<label>Duración<input className={s.input} value={frame.duration||""} maxLength={20} onChange={e=>patchFrame(frame.id,{duration:e.target.value})}/></label>}
          <label>Indicación visual<input className={s.input} value={frame.visual} maxLength={300} onChange={(event) => patchFrame(frame.id, { visual: event.target.value })} /></label>
        </div> : <p className={o.muted}>{frame.visual}</p>}
      </li>)}</ol>
      {shown.notes ? <p className={o.muted}>Notas · {shown.notes}</p> : null}
    </> : <p className={o.empty}>Todavía no hay boceto. Generá la estructura base{aiReady ? " o pedí una propuesta a la IA" : ""}.</p>}
    {editable ? <div className={o.actions}>
      <button type="button" className={buttonClass("secondary", true)} onClick={generateBase} disabled={!format || busy}>{saved || draft ? "Regenerar estructura base" : "Generar estructura base"}</button>
      {(aiReady||!sharedOpen())&&<button type="button" className={buttonClass("secondary", true)} onClick={generateAi} disabled={!aiReady || busy || !format} title={aiReady ? undefined : ai.status?.reason}>{busy ? "Generando…" : "Proponer con IA"}</button>}
      {draft ? <><button type="button" className={buttonClass("primary", true)} onClick={save} disabled={busy}>Guardar boceto</button><button type="button" disabled={busy} className={buttonClass("ghost", true)} onClick={() => { setDraft(null); setAiEntry(undefined); }}>Descartar cambios</button></> : null}
    </div> : null}
  </section>;
}
