"use client";

/* Planificación de contenidos: la pantalla por defecto de la operación mensual de Contenidos.
 * Vistas mes, semana, día y lista; navegación por mes; filtros por canal, estado y búsqueda;
 * alta rápida por día y estado visual de cada publicación. Todo el estado vive en la URL:
 * abrir un contenido agrega `pieza` (y `volver`), y «Volver» recupera el calendario tal como
 * estaba, con el foco en la pieza que se abrió. */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {ProductionMonth} from "./production-month";
import {steps,productionStep,productionLabel,approvedMonth,allowed} from "./production";
import {agencyRole,sharedOpen,axisExample} from "../shared-cache";
import {todayIso as agencyToday} from "../metrics/period";
import { useRef, useState, useMemo } from "react";
import type { OsClient } from "../os-data";
import { useOsStore } from "../os-store";
import { confirmDiscardChanges, useReturnNavigation, useReturnPath } from "../navigation/back";
import { buttonClass } from "../ui";
import s from "../os.module.css";
import { channelGroup } from "./content-collections";
import { CALENDAR_VIEW_LABEL, CALENDAR_VIEWS, calendarDays, calendarHref, isoDay, readCalendarState, shiftDate, type CalendarState, type CalendarView } from "./content-calendar-state";
import { CONTENT_CHANNELS, channelCopy, pieceChannels, pieceFormats } from "./content-channels";
import { ContentPieceForm } from "./content-piece-form";
import { ContentPieceView } from "./content-piece-view";
import { AxisTag, ChannelChip, CONTENT_PLANNERS, ContentDemoBanner, ScheduleTag, Thumb, axisTone, monthLabel, shortDate, useContentDemoTasks, useContentThumbs } from "./content-ui";
import { CONTENT_FLOW, CONTENT_STATES, contentFlowStep, contentSchedule, contentState } from "./content-workflow";
import { useModuleRecords } from "./store";
import type { ModuleRecord } from "./types";
import {editorialAxes} from "./editorial-plan";
import { useContentGuidelinesDoc } from "./use-content-guidelines";
import { useContentOperations } from "./use-content-operations";
import c from "./content.module.css";
import sheet from "./planning.module.css";
import {stateColor} from "./content-health";
import o from "./content-ops.module.css";
import logos from "./calendar-channels.module.css";

const SERVICE = "contenidos" as const;
const REFS = ["piezas", "ejes", "ideas","calendarios"];
const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const todayIso = () => isoDay(new Date());
/** Canales del contenido (normalizados: «Instagram Reels» cuenta como Instagram). */
const channelsOf = (record: ModuleRecord) => Array.from(new Set(pieceChannels(record.values).map((channel) => channelGroup(channel) || channel)));
function Channels({ record, label = false }: { record: ModuleRecord; label?: boolean }) {
  const list = channelsOf(record);
  return <span className={o.chipRow}>{list.length ? list.map((channel) => <ChannelChip key={channel} channel={channel} label={label} />) : <ChannelChip />}</span>;
}
const formatsText = (record: ModuleRecord) => Array.from(new Set(Object.values(pieceFormats(record.values)).filter(Boolean))).join(" · ");

export function ContentCalendarSection({ client, editable, defaultView = "mes" }: { client: OsClient; editable: boolean; defaultView?: CalendarView }) {
  useContentDemoTasks(client);
  const { role, notify } = useOsStore();
  const managed=sharedOpen()&&!axisExample(client.slug);
  const flow=managed?steps.map(([label],i)=>({step:i+1,label})):CONTENT_FLOW;
  const stepOf=(r:ModuleRecord)=>r.values.calendario?productionStep(r.values.estado,r.values.returnState)+1:contentFlowStep(contentState(r));
  const rawParams=useSearchParams();
  const params=useMemo(()=>{
    const query=new URLSearchParams(rawParams);
    if(query.get("vista")==="lista"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(query.get("periodo")||"")&&!query.has("fecha"))query.set("mes",query.get("periodo")!);
    if(sharedOpen()&&!query.has("fecha")&&!query.has("mes"))query.set("fecha",agencyToday());
    return query;
  },[rawParams]);
  const pathname = usePathname();
  const router = useRouter();
  const navigate = useReturnNavigation();
  const origin = useReturnPath();
  const { data } = useModuleRecords(client.slug, SERVICE, REFS);
  const thumbs = useContentThumbs(client);
  const guidelines = useContentGuidelinesDoc(client);
  const operations = useContentOperations(client,guidelines.plan);
  const state = readCalendarState(params, defaultView);
  const query=state.query;
  const [creating, setCreating] = useState<Record<string, string> | null>(null);
  const lastOpened = useRef<string | null>(null);
  const records = data.piezas || [];
  const axisList = editorialAxes(guidelines.plan,client.slug,data.ejes||[]);
  // Filtros locales. Dos clics rápidos deben acumular sus cambios aunque la
  // navegación anterior todavía no se haya reflejado en el árbol de React.
  function replace(patch:Partial<CalendarState>) {
    if(managed&&patch.date&&patch.date.slice(0,7)!==month&&!confirmDiscardChanges())return;
    const live = new URLSearchParams(window.location.search);
    if(!live.has("fecha")&&!live.has("mes"))live.set("fecha",state.date);
    window.history.replaceState(null,"",calendarHref(pathname,live,patch,defaultView));
  }
  function moveListMonth(offset:number) {
    const date=shiftDate(state.date,"lista",offset);
    replace({date,period:date.slice(0,7)});
  }

  const matchesStage = (record: ModuleRecord) => state.stage === "todos" || (/^[1-8]$/.test(state.stage) ? String(stepOf(record)) === state.stage : contentState(record) === state.stage);
  const needle = query.trim().toLocaleLowerCase("es");
  // Responsable y plan se respetan si llegan en un enlace anterior.
  const filtered = records.filter((record) => (state.channel === "todos" || channelsOf(record).includes(state.channel))
    && matchesStage(record)
    && (state.axis === "todos" || record.values.eje === state.axis)
    && (state.owner === "todos" || record.values.responsable === state.owner)
    && (state.plan === "todos" || record.values.plan === state.plan)
    && (!needle || `${record.values.titulo} ${record.values.idea} ${pieceChannels(record.values).map((name) => channelCopy(record.values, name)).join(" ")} ${record.values.copy}`.toLocaleLowerCase("es").includes(needle)));
  const byDate = new Map<string, ModuleRecord[]>();
  for (const record of filtered) { const key = record.values.fecha?.slice(0, 10); if (key) byDate.set(key, [...(byDate.get(key) || []), record].sort((a, b) => (a.values.hora || "99").localeCompare(b.values.hora || "99"))); }
  const calendarView = ["mes", "semana", "dia"].includes(state.view);
  const days = calendarView ? calendarDays(state.date, state.view) : [];
  const month = state.date.slice(0, 7);
  const monthly=data.calendarios.find(r=>r.values.mes===month);
  const canCreate=(date:string)=>editable&&(managed?allowed(agencyRole(role),"content")&&!!approvedMonth(data.calendarios,date):CONTENT_PLANNERS.includes(role));
  const canPlan=canCreate(state.date);
  const anchor = new Date(`${state.date}T12:00:00`);
  const title = state.view === "semana" ? `Semana del ${new Date(`${days[0]}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "long" })}` : state.view === "dia" ? anchor.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }) : anchor.toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  const listed = state.view === "lista" ? filtered.filter((record) => state.period === "todos" || (state.period === "sin-fecha" ? !record.values.fecha : record.values.fecha?.startsWith(state.period))).sort((a, b) => `${a.values.fecha || "9999"}${a.values.hora || ""}`.localeCompare(`${b.values.fecha || "9999"}${b.values.hora || ""}`)) : [];
  const undated = filtered.filter((record) => !record.values.fecha);
  const hours = Array.from(new Set([...Array.from({ length: 16 }, (_, index) => index + 7), ...days.flatMap((day) => (byDate.get(day) || []).map((record) => Number((record.values.hora || "").split(":")[0])).filter((hour) => Number.isInteger(hour)))])).sort((a, b) => a - b);
  const legacyChannels = Array.from(new Set(records.flatMap(channelsOf))).filter((channel) => !(CONTENT_CHANNELS as readonly string[]).includes(channel)).sort();
  const counts = (name: string) => records.filter((record) => (name === "todos" || channelsOf(record).includes(name)) && (state.view==="lista" ? state.period==="todos" || (state.period==="sin-fecha" ? !record.values.fecha : record.values.fecha?.startsWith(state.period)) : state.view !== "mes" || record.values.fecha?.startsWith(month))).length;
  const filtersOn = state.stage !== "todos" || state.axis !== "todos" || state.owner !== "todos" || state.plan !== "todos" || state.channel !== "todos" || Boolean(query);
  const open = state.piece ? records.find((record) => record.id === state.piece && record.client === client.slug) : undefined;
  const periods = Array.from(new Set([month,...data.calendarios.map(r=>r.values.mes),...records.map((record) => record.values.fecha?.slice(0, 7)).filter(Boolean)])).sort();

  function openPiece(record: ModuleRecord) {
    lastOpened.current = record.id;
    navigate(calendarHref(pathname, params, { piece: record.id }, defaultView));
  }
  const closeTarget = origin ?? calendarHref(pathname, params, { piece: null }, defaultView);
  function closePiece() {
    if (!confirmDiscardChanges()) return;
    const id = lastOpened.current || state.piece;
    // Esperar el montaje del botón, también si el router remonta la sección completa.
    if (id && new URL(closeTarget, window.location.href).pathname === pathname) {
      const selector = `button[data-piece="${CSS.escape(id)}"]`;
      const observer = new MutationObserver(() => {
        const trigger = document.querySelector<HTMLElement>(selector);
        if (!trigger || !trigger.getClientRects().length) return;
        observer.disconnect();
        window.clearTimeout(stop);
        if (!document.activeElement || document.activeElement === document.body) {
          trigger.focus({ preventScroll: true });
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "style"] });
      const stop = window.setTimeout(() => observer.disconnect(), 10000);
    }
    router.replace(closeTarget, { scroll: false });
  }
  function create(values: Record<string, string>) {
    if (!guidelines.hydrated) { notify("Esperá a que carguen los lineamientos de la cuenta.", "error"); return; }
    // Responsables y validadores salen de Lineamientos; no se cargan por contenido.
    const record = operations.saveDraft({ ...creating, ...values, ...guidelines.ownerValues() });
    if (record) { setCreating(null); notify("Contenido creado en Borrador", "success"); openPiece(record); }
  }
  function item(record: ModuleRecord, large = false) {
    const st = contentState(record);
    return <button type="button" className={c.calendarItem} data-large={large || undefined} key={record.id} data-piece={record.id} data-step={stepOf(record)} data-state={st} onClick={() => openPiece(record)} title={`${record.values.titulo} · ${record.values.calendario?productionLabel(st):st}`}>
      {!large ? <span className={logos.heading}>
        <Channels record={record} />
        {record.values.hora ? <time>{record.values.hora}</time> : null}
      </span> : null}
      <Thumb src={thumbs(record.id)} title={record.values.titulo} channel={channelsOf(record)[0]} size={large ? "md" : "xs"} decorative />
      <span className={`${c.calText} ${logos.summary}`}>
        <strong>{large && record.values.hora ? `${record.values.hora} · ` : ""}{record.values.titulo}</strong>
        <span>{large ? <Channels record={record} /> : null}{record.values.calendario?productionLabel(st):st}<ScheduleTag record={record} compact /></span>
        {large ? <><small className={c.muted}>{formatsText(record) || "Formato a definir"}</small><AxisTag axes={axisList} id={record.values.eje} /></> : <i className={c.axisDot} data-tone={axisTone(axisList, record.values.eje)} title={axisList.find((axis) => axis.id === record.values.eje)?.values.nombre || "Sin eje"} />}
      </span>
    </button>;
  }

  if (open) return <ContentPieceView key={open.id} client={client} record={open} editable={editable} onClose={closePiece} />;

  return <div className={c.section}>
    <section className={c.workPanel} aria-labelledby="content-calendar">
      <header className={c.workHead}>
        <div><h2 id="content-calendar">Planificación de contenidos</h2>{records.some((record) => record.source === "demo") ? <span className={c.demoTag}>Incluye contenidos de ejemplo</span> : null}</div>
        <button className={buttonClass("primary", true)} disabled={!canPlan} onClick={() => setCreating({ fecha: managed || calendarView || state.period===month ? state.date : "" })}>Nuevo contenido</button>
      </header>
      <div className={c.toolbar}>
        {calendarView ? <div className={c.calNavigation}><button className={buttonClass("secondary", true)} aria-label={state.view === "mes" ? "Mes anterior" : state.view === "semana" ? "Semana anterior" : "Día anterior"} onClick={() => replace({ date: shiftDate(state.date, state.view, -1) })}>‹</button><strong aria-live="polite">{title}</strong><button className={buttonClass("secondary", true)} aria-label={state.view === "mes" ? "Mes siguiente" : state.view === "semana" ? "Semana siguiente" : "Día siguiente"} onClick={() => replace({ date: shiftDate(state.date, state.view, 1) })}>›</button><button className={buttonClass("ghost", true)} onClick={() => replace({ date: todayIso() })}>Hoy</button></div>
          : <div className={sheet.period}>
            <button type="button" className={buttonClass("secondary",true)} aria-label="Mes anterior" onClick={()=>moveListMonth(-1)}>‹</button>
            <label className={c.periodSelect}>Período<select className={s.input} value={state.period} onChange={({target:{value}}) => replace({period:value,...(/^\d{4}-/.test(value)?{date:value+"-01"}:{})})}><option value="todos">Todos los meses</option>{periods.map((period) => <option key={period} value={period}>{monthLabel(period)}</option>)}<option value="sin-fecha">Sin fecha</option></select></label>
            <button type="button" className={buttonClass("secondary",true)} aria-label="Mes siguiente" onClick={()=>moveListMonth(1)}>›</button></div>}
        <div className={s.segmented} role="group" aria-label="Vista del calendario">{CALENDAR_VIEWS.map((id) => <button key={id} type="button" aria-pressed={state.view === id} onClick={() => replace({view:id,period:id==="lista"?month:"todos"})}>{CALENDAR_VIEW_LABEL[id]}</button>)}</div>
      </div>
      {managed&&<ProductionMonth key={month+"-"+(monthly?.updatedAt||"")} item={monthly} editable={editable} slug={client.slug} month={month} pieces={records.filter(r=>r.values.calendario==="MES-"+month)} openPiece={openPiece}/>}
      <div className={o.calFilters+" "+sheet.filters}>
        <div className={`${c.channelFilter} ${logos.filters}`} role="group" aria-label="Canal">{["todos", ...CONTENT_CHANNELS, ...legacyChannels].map((name) => <button key={name} type="button" aria-pressed={state.channel === name} onClick={() => replace({ channel: name })}>{name === "todos" ? <span>Todos</span> : <ChannelChip channel={name} label />}<em>{counts(name)}</em></button>)}</div>
        <label className={o.inlineField}><span>Estado</span><select className={s.input} value={state.stage} onChange={(event) => replace({ stage: event.target.value })}><option value="todos">Todos</option><optgroup label="Etapas">{flow.map((step) => <option key={step.step} value={String(step.step)}>{step.step}. {step.label}</option>)}</optgroup><optgroup label="Estados">{CONTENT_STATES.map((name) => <option key={name} value={name}>{managed?productionLabel(name):name}</option>)}</optgroup></select></label>
        <label className={o.inlineField}><span>Buscar</span><input className={s.input} type="search" aria-label="Buscar contenido" value={query} onChange={(event) => replace({query:event.target.value})} placeholder="Título, idea o copy" /></label>
        {axisList.length>0&&<label className={o.inlineField}><span>Eje temático</span><select className={s.input} value={state.axis} onChange={event=>replace({axis:event.target.value})}><option value="todos">Todos</option>{axisList.map(axis=><option key={axis.id} value={axis.id}>{axis.values.nombre}</option>)}</select></label>}
        {filtersOn ? <button type="button" className={buttonClass("ghost", true)} onClick={() => { replace({ stage: "todos", axis: "todos", owner: "todos", plan: "todos", channel: "todos", query: "" }); }}>Limpiar filtros</button> : null}
      </div>
      <div className={c.calendarScroll} data-mode={state.view}>
        {state.view === "mes" ? <div className={c.calendar} role="grid" aria-label={`Calendario editorial · ${title}`}>
          {WEEKDAYS.map((day) => <div className={c.dayHeading} key={day} role="columnheader">{day}</div>)}{days.map((day) => { const list = byDate.get(day) || []; const date = new Date(`${day}T12:00:00`); return <div className={c.monthDay} key={day} data-outside={day.slice(0, 7) !== month} data-empty={!list.length} data-today={day === todayIso()} role="gridcell" aria-label={`${day}: ${list.length} contenidos`}><button className={c.dayNumber} disabled={!canCreate(day)} onClick={() => setCreating({ fecha: day })} aria-label={`Crear contenido el ${day}`}><span>{date.getDate()}<small className={c.mobileOnly}> {date.toLocaleDateString("es-AR", { weekday: "short" })}</small></span><span aria-hidden="true">+</span></button>{list.map((record) => item(record))}</div>; })}
        </div> : state.view === "semana" ? <div className={c.agenda} style={{ gridTemplateColumns: `54px repeat(${days.length}, minmax(120px, 1fr))` }} aria-label="Agenda semanal"><div className={c.dayHeading}>Hora</div>{days.map((day) => <div className={c.dayHeading} key={day} data-today={day === todayIso()}>{new Date(`${day}T12:00:00`).toLocaleDateString("es-AR", { weekday: "short", day: "numeric" })}</div>)}<div className={c.hour}>Sin hora</div>{days.map((day) => <div className={c.hourCell} key={`undated-${day}`}>{(byDate.get(day) || []).filter((record) => !record.values.hora).map((record) => item(record))}</div>)}{hours.map((hour) => <div className={c.agendaRow} key={hour}><div className={c.hour}>{String(hour).padStart(2, "0")}:00</div>{days.map((day) => <div className={c.hourCell} key={day}>{(byDate.get(day) || []).filter((record) => record.values.hora && Number(record.values.hora.split(":")[0]) === hour).map((record) => item(record))}{canCreate(day) ? <button className={c.addSlot} aria-label={`Crear contenido el ${day} a las ${hour}:00`} onClick={() => setCreating({ fecha: day, hora: `${String(hour).padStart(2, "0")}:00` })}>+</button> : null}</div>)}</div>)}</div>
        : state.view === "dia" ? <div className={c.dayView} aria-label="Agenda diaria">{(byDate.get(state.date) || []).length ? (byDate.get(state.date) || []).map((record) => item(record, true)) : <p className={c.empty}>Sin publicaciones para este día.</p>}{canPlan ? <button className={buttonClass("ghost", true)} onClick={() => setCreating({ fecha: state.date })}>Crear contenido el {state.date}</button> : null}</div>
        : <><table className={sheet.table} aria-label="Contenidos planificados">
          <caption>{state.period==="sin-fecha"?"Sin fecha":state.period==="todos"?"Todos los meses":monthLabel(state.period)} · {listed.length} {listed.length===1?"contenido":"contenidos"}</caption>
          <thead><tr>{["Contenido","Estado","Canales","Tipo / formato","Eje temático","Publicación","Responsable"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{listed.map(record=>{const st=contentState(record);return <tr key={record.id} style={{"--accent":stateColor(st)} as React.CSSProperties}>
            <td><div className={sheet.piece}><Thumb src={thumbs(record.id)} title={record.values.titulo} channel={channelsOf(record)[0]} size="sm" decorative /><button type="button" aria-label={record.values.titulo||"Sin título"} data-piece={record.id} onClick={()=>openPiece(record)}>{record.values.titulo||"Sin título"}{record.source==="demo"?<small>Ejemplo</small>:null}</button></div></td>
            <td><span className={sheet.state}><i/>{record.values.calendario?productionLabel(st):st}</span></td>
            <td data-label="Canales"><Channels record={record} label/></td>
            <td data-label="Tipo / formato">{formatsText(record)||"Por definir"}</td>
            <td data-label="Eje temático">{axisList.find(axis=>axis.id===record.values.eje)?.values.nombre||"Sin eje"}</td>
            <td data-label="Publicación"><time dateTime={record.values.fecha||undefined}>{shortDate(record.values.fecha)}</time><small>{record.values.hora||"Sin hora"} · {contentSchedule(record).label}</small></td>
            <td data-label="Responsable">{record.values.responsable||"Sin asignar"}</td>
          </tr>})}</tbody>
        </table>{!listed.length?<p className={c.empty}>No hay contenidos con estos filtros.</p>:null}</>}
      </div>
      <div className={c.legend} role="group" aria-label="Etapas">{flow.map((step) => <button type="button" key={step.step} data-step={step.step} aria-pressed={state.stage === String(step.step)} onClick={() => replace({ stage: state.stage === String(step.step) ? "todos" : String(step.step) })}><i />{step.label}</button>)}</div>
      {calendarView && undated.length ? <p className={c.empty}>{undated.length} contenidos sin fecha. <button type="button" className={c.linkButton} onClick={() => replace({ view: "lista", period: "sin-fecha" })}>Verlos en la lista</button></p> : null}
    </section>
    <ContentDemoBanner client={client} records={records} editable={canPlan} />
    {creating ? <ContentPieceForm client={client} initial={creating} axes={axisList} onClose={() => setCreating(null)} onSave={create} /> : null}
  </div>;
}
