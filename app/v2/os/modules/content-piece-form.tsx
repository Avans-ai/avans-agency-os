"use client";

/* Alta y edición de un contenido: solo título, eje temático, idea, canales, formato por canal y
 * URL de referencia. La fecha llega desde el calendario; los responsables salen de Lineamientos;
 * el copy y el wireframe se trabajan en la ficha. */
import {canEditDiscovery} from "../discovery/permissions";
import {useOsStore as usePlanStore} from "../os-store";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { OsClient } from "../os-data";
import { useUnsavedChanges } from "../navigation/back";
import { OSModal } from "../overlays";
import { buttonClass } from "../ui";
import s from "../os.module.css";
import { CHANNEL_FORMATS, CONTENT_CHANNELS, channelProblems, channelValues, isContentChannel, pieceChannels, pieceFormats } from "./content-channels";
import { ChannelChip } from "./content-ui";
import { safeContentUrl } from "./content-workflow";
import type { ModuleRecord } from "./types";
import o from "./content-ops.module.css";

const longDate = (date?: string) => /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? new Date(`${date}T12:00:00`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }) : "";

export function ContentPieceForm({ client, initial, axes, proposal=false, title = "Nuevo contenido", submitLabel = "Crear contenido", onClose, onSave }: {
  proposal?:boolean; client: OsClient; initial: Record<string, string>; axes: ModuleRecord[]; title?: string; submitLabel?: string;
  onClose: () => void; onSave: (values: Record<string, string>) => void;
}) {
  const [start] = useState(() => ({ titulo: initial.titulo || "", eje: initial.eje || "", idea: initial.idea || "", referencia: initial.referencia || "", channels: pieceChannels(initial), formats: pieceFormats(initial) }));
  const [details,setDetails]=useState(()=>({fecha:initial.fecha||"",copy:initial.copy||"",brief:initial.brief||"",controlPM:initial.controlPM||""}));
  const [values, setValues] = useState({ titulo: start.titulo, eje: start.eje, idea: start.idea, referencia: start.referencia });
  const [channels, setChannels] = useState<string[]>(start.channels);
  const [formats, setFormats] = useState<Record<string, string>>(start.formats);
  const [error, setError] = useState("");
  const dirty = proposal || JSON.stringify({ ...values, channels, formats }) !== JSON.stringify({ titulo: start.titulo, eje: start.eje, idea: start.idea, referencia: start.referencia, channels: start.channels, formats: start.formats });
  useUnsavedChanges("content-piece-form", dirty);
  const legacy = start.channels.filter((channel) => !isContentChannel(channel));
  const planAccess=canEditDiscovery(usePlanStore().role,client);
  const activeAxes = axes.filter((axis) => axis.client === client.slug && (axis.values.estado !== "Pausado" || axis.id === start.eje));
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
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!values.titulo.trim()) { setError("Completá el título."); document.getElementById("piece-titulo")?.focus(); return; }
    const problems = channelProblems(channels, formats).filter((problem) => problem.kind !== "unknown" || !formats[problem.channel || ""]);
    if (problems.length) { setError(problems[0].message); return; }
    if (values.referencia.trim() && !safeContentUrl(values.referencia.trim())) { setError("La URL de referencia debe empezar con http:// o https://."); document.getElementById("piece-referencia")?.focus(); return; }
    setError("");
    if(proposal && !details.copy.trim()){setError("Revisá el copy antes de guardar la propuesta.");return;}
    onSave({ ...(proposal?{...details,ideaPlanSource:"claude"}:{}), titulo: values.titulo.trim(), eje: values.eje, idea: values.idea.trim(), referencia: values.referencia.trim(), ...channelValues(channels, formats) });
  }

  return <OSModal title={title} titleId="content-piece-form-title" onClose={onClose} footer={<><button type="button" className={buttonClass("ghost")} onClick={onClose}>Cancelar</button><button type="submit" form="content-piece-form" className={buttonClass("primary")}>{submitLabel}</button></>}>
    <form id="content-piece-form" className={o.form} onSubmit={submit} noValidate>
      {proposal?<p className={o.formContext}>Borrador editable. Revisá el canal, la fecha y el texto. La aprobación sigue en manos del equipo.</p>:initial.fecha ? <p className={o.formContext}>Fecha prevista: <strong>{longDate(initial.fecha)}</strong>{initial.hora ? ` · ${initial.hora}` : ""}. Responsables y validadores: según Lineamientos.</p> : <p className={o.formContext}>Responsables y validadores: según Lineamientos.</p>}
      {error ? <p role="alert" className={s.fieldError}>{error}</p> : null}
      <div className={o.field}><label htmlFor="piece-titulo">Título *</label><input id="piece-titulo" className={s.input} value={values.titulo} onChange={set("titulo")} maxLength={160} autoFocus /></div>
      <div className={o.field}><label htmlFor="piece-eje">Eje temático</label>
        <select id="piece-eje" className={s.input} value={values.eje} onChange={set("eje")}><option value="">Elegí un eje…</option>{activeAxes.map((axis) => <option key={axis.id} value={axis.id}>{axis.values.nombre || axis.id}</option>)}</select>
        {!activeAxes.length ? <small className={o.hint}>Todavía no hay ejes. {planAccess?<Link className={s.link} href={`/v2/clientes/${client.slug}?view=plan#plan-contenidos`}>Cargalos en el plan de marketing</Link>:"Pedile al gestor que valide un eje en el plan."}</small> : null}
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
    </form>
  </OSModal>;
}
