"use client";

/* Alta y edición de un contenido: solo título, eje temático, idea, canales, formato por canal y
 * URL de referencia. La fecha llega desde el calendario; los responsables salen de Lineamientos;
 * se prepara el primer borrador por canal antes del guardado y se edita en la ficha. */
import {canEditDiscovery} from "../discovery/permissions";
import {useOsStore as usePlanStore} from "../os-store";
import Link from "next/link";
import { useRef, useEffect, useState, type FormEvent } from "react";
import type { OsClient } from "../os-data";
import { useUnsavedChanges } from "../navigation/back";
import { Sparkles } from "lucide-react";
import {approvedMonth} from "./production";
import {useModuleRecords} from "./store";
import {sharedOpen,axisExample, sharedAttempts,sharedDraftAi,sharedAccess } from "../shared-cache";
import { missingChannels,preparePublication,proposalSeed } from "./prepare-publication";
import { OSModal } from "../overlays";
import { buttonClass } from "../ui";
import s from "../os.module.css";
import { CHANNEL_FORMATS, CONTENT_CHANNELS, channelProblems, channelValues, isContentChannel, pieceChannels, pieceFormats } from "./content-channels";
import { ChannelChip } from "./content-ui";
import { safeContentUrl } from "./content-workflow";
import type { ModuleRecord } from "./types";
import o from "./content-ops.module.css";

const longDate = (date?: string) => /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? new Date(`${date}T12:00:00`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }) : "";

export function ContentPieceForm({ client, initial, axes, proposal=false, editing=false, title = "Nuevo contenido", submitLabel = "Crear contenido", onClose, onSave }: {
  editing?:boolean; proposal?:boolean; client: OsClient; initial: Record<string, string>; axes: ModuleRecord[]; title?: string; submitLabel?: string;
  onClose: () => void; onSave: (values: Record<string, string>) => void;
}) {
  const {data}=useModuleRecords(client.slug,"contenidos",["calendarios"]);
  const monthRequired=sharedOpen()&&!axisExample(client.slug)&&!editing;
  const [start] = useState(() => ({ titulo: initial.titulo || "", eje: initial.eje || "", idea: initial.idea || "", referencia: initial.referencia || "", channels: pieceChannels(initial), formats: pieceFormats(initial) }));
  const [details,setDetails]=useState(()=>({fecha:initial.fecha||"",copy:initial.copy||"",brief:initial.brief||"",controlPM:initial.controlPM||""}));
  const [values, setValues] = useState({ titulo: start.titulo, eje: start.eje, idea: start.idea, referencia: start.referencia });
  const [channels, setChannels] = useState<string[]>(start.channels);
  const [formats, setFormats] = useState<Record<string, string>>(start.formats);
  const [error, setError] = useState("");
  const [withRules,setWithRules]=useState(initial.usarLineamientos!=="no");
  const [busy,setBusy]=useState(false);
  const inflight=useRef<AbortController | null>(null);
  useEffect(()=>()=>{inflight.current?.abort();},[]);
  const eligible = sharedAccess(client.slug) && sharedDraftAi(client.slug) && (!editing ||
    (!initial.copy && !initial.copysPorCanal && !initial.wireframe && !initial.wireframesPorCanal && initial.estado==="Borrador"));
  const [generate,setGenerate]=useState(!editing);
  const input:Record<string,string>={...(monthRequired?{fecha:details.fecha}:{}),...(proposal?{...details,ideaPlanSource:"claude"}:{}),titulo:values.titulo.trim(),eje:values.eje,
    idea:values.idea.trim(),referencia:values.referencia.trim(),...channelValues(channels,formats)};
  const seed=proposal?proposalSeed(input,initial):input;
  const missing=missingChannels(seed);
  const canGenerate=eligible && sharedAttempts()>0 && (!proposal||missing.length>0);
  const dirty = busy || proposal || JSON.stringify({ ...values, channels, formats }) !== JSON.stringify({ titulo: start.titulo, eje: start.eje, idea: start.idea, referencia: start.referencia, channels: start.channels, formats: start.formats });
  useUnsavedChanges("content-piece-form", dirty);
  const legacy = start.channels.filter((channel) => !isContentChannel(channel));
  const planAccess=canEditDiscovery(usePlanStore().role,client);
  const activeAxes = axes.filter((axis) => axis.client === client.slug && ((axis.values.estado !== "Pausado" && axis.values.estado !== "En revisión") || axis.id === start.eje));
  const set = (key: keyof typeof values) => (event: { target: { value: string } }) => setValues((current) => ({ ...current, [key]: event.target.value }));

  function toggle(channel: string) {
    setChannels((list) => list.includes(channel) ? list.filter((item) => item !== channel) : [...list, channel]);
    // Un formato que no existe en el canal nunca queda elegido.
    setFormats((map) => {
      const next = { ...map };
      if (isContentChannel(channel) && next[channel] && !CHANNEL_FORMATS[channel].includes(next[channel])) delete next[channel];
      if (isContentChannel(channel) && !next[channel] && CHANNEL_FORMATS[channel].length === 1) next[channel] = CHANNEL_FORMATS[channel][0];
      return next;
    });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inflight.current) return;
    if(monthRequired&&!approvedMonth(data.calendarios,details.fecha)){setError("Elegí una fecha de un mes aprobado en Planificación.");return;}
    if (!values.titulo.trim()) { setError("Completá el título."); document.getElementById("piece-titulo")?.focus(); return; }
    const problems = channelProblems(channels, formats).filter((problem) => problem.kind !== "unknown" || !formats[problem.channel || ""]);
    if (problems.length) { setError(problems[0].message); return; }
    if (values.referencia.trim() && !safeContentUrl(values.referencia.trim())) { setError("La URL de referencia debe empezar con http:// o https://."); document.getElementById("piece-referencia")?.focus(); return; }
    setError("");
    if(proposal && !details.copy.trim()){setError("Revisá el copy antes de guardar la propuesta.");return;}
    if (!canGenerate || !generate) { onSave(seed); return; }
    const controller=new AbortController();
    inflight.current=controller;
    setBusy(true);
    try {
      const prepared=await preparePublication(client.slug,seed,withRules,controller.signal);
      if (!controller.signal.aborted) onSave(prepared);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError((failure instanceof Error ? failure.message : "No se pudo generar el contenido.")+" Conservamos tus datos en el formulario. Podés continuar a mano.");
        setGenerate(false);
      }
    } finally {
      if (!controller.signal.aborted) { inflight.current=null; setBusy(false); }
    }
  }

  return <OSModal title={title} titleId="content-piece-form-title" onClose={()=>{if(!busy)onClose();}} footer={<>
    <button type="button" className={buttonClass("ghost")} disabled={busy} onClick={onClose}>Cancelar</button>
    <button type="submit" disabled={busy} form="content-piece-form" className={buttonClass("primary")}>
      {busy?"Preparando…":canGenerate&&generate&&editing?"Generar y guardar":submitLabel}
    </button>
  </>}>
    <form id="content-piece-form" onSubmit={submit} noValidate aria-busy={busy}>
    {busy?<div className={o.preparing} role="status"><Sparkles aria-hidden size={22}/><strong>Claude está preparando el copy y los bocetos</strong><span>{missing.join(" · ")}</span></div>:null}
    <fieldset className={o.form} disabled={busy} hidden={busy}>
      {monthRequired&&!proposal?<div className={o.field}><label htmlFor="piece-date">Fecha de publicación *</label><input className={s.input} id="piece-date" type="date" value={details.fecha} onChange={e=>setDetails({...details,fecha:e.target.value})}/></div>:null}
      {monthRequired&&!approvedMonth(data.calendarios,details.fecha)&&<p className={o.hint}>Para guardar, elegí una fecha de un calendario aprobado en Planificación.</p>}
      {proposal?<p className={o.formContext}>Borrador editable. Revisá el canal, la fecha y el texto. La aprobación sigue en manos del equipo.</p>:monthRequired?null:initial.fecha ? <p className={o.formContext}>Fecha prevista: <strong>{longDate(initial.fecha)}</strong>{initial.hora ? ` · ${initial.hora}` : ""}. Responsables y validadores: según Lineamientos.</p> : <p className={o.formContext}>Responsables y validadores: según Lineamientos.</p>}

      <div className={o.field}><label htmlFor="piece-titulo">Título *</label><input id="piece-titulo" className={s.input} value={values.titulo} onChange={set("titulo")} maxLength={160} autoFocus /></div>
      <div className={o.field}><label htmlFor="piece-eje">Eje temático</label>
        <select id="piece-eje" className={s.input} value={values.eje} onChange={set("eje")}><option value="">Elegí un eje…</option>{activeAxes.map((axis) => <option key={axis.id} value={axis.id}>{axis.values.nombre || axis.id}</option>)}</select>
        {!activeAxes.length ? <small className={o.hint}>Todavía no hay ejes. {planAccess?<Link className={s.link} href={`/v2/clientes/${client.slug}?view=plan&tab=estrategia#plan-contenidos`}>Cargalos en el plan de marketing</Link>:"Pedile al gestor que valide un eje en el plan."}</small> : null}
      </div>
      <div className={o.field}><label htmlFor="piece-idea">Idea o concepto</label><textarea id="piece-idea" className={s.input} rows={3} maxLength={1500} value={values.idea} onChange={set("idea")} placeholder="Qué queremos contar y por qué" /></div>
      <fieldset className={o.channels}>
        <legend>Canales *</legend>
        <div className={o.channelPicks}>{[...CONTENT_CHANNELS, ...legacy].map((channel) => <label key={channel} className={o.channelPick} data-on={channels.includes(channel) || undefined}>
          <input type="checkbox" checked={channels.includes(channel)} onChange={() => toggle(channel)} /><ChannelChip channel={channel} label />
        </label>)}</div>
      </fieldset>
      {channels.length ? <fieldset className={o.formats}>
        <legend>Formato por canal *</legend>
        {channels.map((channel) => {
          const options = isContentChannel(channel) ? CHANNEL_FORMATS[channel] : formats[channel] ? [formats[channel]] : [];
          return <div className={o.formatRow} key={channel}>
            <label htmlFor={`piece-format-${channel}`}><ChannelChip channel={channel} label /></label>
            <select id={`piece-format-${channel}`} className={s.input} value={formats[channel] || ""} onChange={(event) => setFormats((map) => ({ ...map, [channel]: event.target.value }))}>
              <option value="">Elegí el formato…</option>
              {options.map((format) => <option key={format} value={format}>{format}</option>)}
            </select>
          </div>;
        })}
      </fieldset> : null}
      {proposal&&<>
        <div className={o.field}><label htmlFor="idea-fecha">Fecha propuesta</label>
          <input id="idea-fecha" className={s.input} type="date" value={details.fecha} onChange={e=>setDetails({...details,fecha:e.target.value})}/>
        </div>
        {([["copy","Copy sugerido"],["brief","Indicaciones para Diseño"],["controlPM","Puntos para revisar con el PM"]] as const).map(([k,label])=>
          <div key={k} className={o.field}><label htmlFor={"idea-"+k}>{label}</label>
            <textarea id={"idea-"+k} className={s.input} rows={k==="copy"?5:3} maxLength={k==="copy"?2200:900} value={details[k]} onChange={e=>setDetails({...details,[k]:e.target.value})}/>
          </div>)}
      </>}
      <div className={o.field}><label htmlFor="piece-referencia">URL de referencia</label><input id="piece-referencia" className={s.input} type="url" inputMode="url" value={values.referencia} onChange={set("referencia")} placeholder="https://…" maxLength={500} /></div>
      {canGenerate?<div className={o.createAssist}>
        <label><input type="checkbox" checked={generate} onChange={e=>setGenerate(e.target.checked)}/>Preparar copy y boceto por canal con Claude</label>
        {generate&&<>
          <small>Se envían el título, la idea, el eje y los formatos elegidos. Se usa una prueba para {proposal?"los canales pendientes":"todos los canales"}.</small>
          <label><input type="checkbox" checked={withRules} onChange={e=>setWithRules(e.target.checked)}/>Incluir lineamientos del plan de marketing</label>
        </>}
      </div>:eligible&&!sharedAttempts()&&missing.length>0?<small className={o.hint}>Se agotó el cupo de Claude. Podés guardar y editar el borrador a mano.</small>:null}
    </fieldset>
    {error ? <p role="alert" className={s.fieldError}>{error}</p> : null}
    </form>
  </OSModal>;
}
