"use client";

/* Calendario de contenidos: la pantalla por defecto de la operación mensual de Contenidos.
 * Vistas mes, semana, día y lista; navegación por mes; filtros por canal, estado y búsqueda;
 * alta rápida por día y estado visual de cada publicación. Todo el estado vive en la URL:
 * abrir un contenido agrega `pieza` (y `volver`), y «Volver» recupera el calendario tal como
 * estaba, con el foco en la pieza que se abrió. */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {sharedOpen} from "../shared-cache";
import {todayIso as agencyToday} from "../metrics/period";
import { useEffect, useRef, useState, useMemo } from "react";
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
import { AxisTag, ChannelChip, CONTENT_PLANNERS, ContentDemoBanner, ScheduleTag, StageDots, StagePill, Thumb, axisTone, monthLabel, shortDate, useContentDemoTasks, useContentThumbs } from "./content-ui";
import { CONTENT_FLOW, CONTENT_STATES, contentFlowStep, contentSchedule, contentState } from "./content-workflow";
import { useModuleRecords } from "./store";
import type { ModuleRecord } from "./types";
import { useContentGuidelinesDoc } from "./use-content-guidelines";
import { useContentOperations } from "./use-content-operations";
import c from "./content.module.css";
import o from "./content-ops.module.css";
import logos from "./calendar-channels.module.css";

const SERVICE = "contenidos" as const;
const REFS = ["piezas", "ejes", "ideas"];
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
  const canPlan = editable && CONTENT_PLANNERS.includes(role);
  const rawParams=useSearchParams();
  const params=useMemo(()=>{
    const query=new URLSearchParams(rawParams);
    if(sharedOpen()&&!query.has("fecha")&&!query.has("mes"))query.set("fecha",agencyToday());
    return query;
  },[rawParams]);
  const pathname = usePathname();
  const router = useRouter();
  const navigate = useReturnNavigation();
  const origin = useReturnPath();
  const { data } = useModuleRecords(client.slug, SERVICE, REFS);
  const thumbs = useContentThumbs(client);
  const operations = useContentOperations(client);
  const guidelines = useContentGuidelinesDoc(client);
  const state = readCalendarState(params, defaultView);
  const [query, setQuery] = useState(state.query);
  const [creating, setCreating] = useState<Record<string, string> | null>(null);
  const lastOpened = useRef<string | null>(null);
  const records = data.piezas || [];
  const axisList = data.ejes || [];
  const replace = (patch: Partial<CalendarState>) => router.replace(calendarHref(pathname, params, patch, defaultView), { scroll: false });

  // La búsqueda se escribe en la URL con una pequeña demora para no recargar en cada tecla.
  useEffect(() => {
    if (query === state.query) return;
    const timer = window.setTimeout(() => router.replace(calendarHref(pathname, params, { query }, defaultView), { scroll: false }), 250);
    return () => window.clearTimeout(timer);
  }, [query, state.query, pathname, params, router, defaultView]);

  const matchesStage = (record: ModuleRecord) => state.stage === "todos" || (/^[1-8]$/.test(state.stage) ? String(contentFlowStep(contentState(record))) === state.stage : contentState(record) === state.stage);
  const needle = query.trim().toLocaleLowerCase("es");
  // Eje, responsable y plan ya no tienen control propio, pero se respetan si llegan en un enlace anterior.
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
  const anchor = new Date(`${state.date}T12:00:00`);
  const title = state.view === "semana" ? `Semana del ${new Date(`${days[0]}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "long" })}` : state.view === "dia" ? anchor.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }) : anchor.toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  const listed = state.view === "lista" ? filtered.filter((record) => state.period === "todos" || (state.period === "sin-fecha" ? !record.values.fecha : record.values.fecha?.startsWith(state.period))).sort((a, b) => `${a.values.fecha || "9999"}${a.values.hora || ""}`.localeCompare(`${b.values.fecha || "9999"}${b.values.hora || ""}`)) : [];
  const undated = filtered.filter((record) => !record.values.fecha);
  const hours = Array.from(new Set([...Array.from({ length: 16 }, (_, index) => index + 7), ...days.flatMap((day) => (byDate.get(day) || []).map((record) => Number((record.values.hora || "").split(":")[0])).filter((hour) => Number.isInteger(hour)))])).sort((a, b) => a - b);
  const legacyChannels = Array.from(new Set(records.flatMap(channelsOf))).filter((channel) => !(CONTENT_CHANNELS as readonly string[]).includes(channel)).sort();
  const counts = (name: string) => records.filter((record) => (name === "todos" || channelsOf(record).includes(name)) && (state.view !== "mes" || record.values.fecha?.startsWith(month))).length;
  const filtersOn = state.stage !== "todos" || state.axis !== "todos" || state.owner !== "todos" || state.plan !== "todos" || state.channel !== "todos" || Boolean(query);
  const open = state.piece ? records.find((record) => record.id === state.piece && record.client === client.slug) : undefined;
  const periods = Array.from(new Set(records.map((record) => record.values.fecha?.slice(0, 7)).filter(Boolean))).sort();

  function openPiece(record: ModuleRecord) {
    lastOpened.current = record.id;
    navigate(calendarHref(pathname, params, { piece: record.id }, defaultView));
  }
  const closeTarget = origin ?? calendarHref(pathname, params, { piece: null }, defaultView);
  function closePiece() {
    if (!confirmDiscardChanges()) return;
    const id = state.piece;
    router.replace(closeTarget, { scroll: false });
    // Si el foco no volvió solo al disparador, se devuelve a la pieza en el calendario.
    window.setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>(`[data-piece="${CSS.escape(lastOpened.current || id || "")}"]`)?.focus();
    }, 120);
  }
  function create(values: Record<string, string>) {
    if (!guidelines.hydrated) { notify("Esperá a que carguen los lineamientos de la cuenta.", "error"); return; }
    // Responsables y validadores salen de Lineamientos; no se cargan por contenido.
    const record = operations.saveDraft({ ...creating, ...values, ...guidelines.ownerValues() });
    if (record) { setCreating(null); notify("Contenido creado en Borrador", "success"); openPiece(record); }
  }
  function item(record: ModuleRecord, large = false) {
    const st = contentState(record);
    return <button type="button" className={c.calendarItem} data-large={large || undefined} key={record.id} data-piece={record.id} data-step={contentFlowStep(st)} data-state={st} onClick={() => openPiece(record)} title={`${record.values.titulo} · ${st}`}>
      {!large ? <span className={logos.heading}>
        <Channels record={record} />
        {record.values.hora ? <time>{record.values.hora}</time> : null}
      </span> : null}
      <Thumb src={thumbs(record.id)} title={record.values.titulo} channel={channelsOf(record)[0]} size={large ? "md" : "xs"} decorative />
      <span className={`${c.calText} ${logos.summary}`}>
        <strong>{large && record.values.hora ? `${record.values.hora} · ` : ""}{record.values.titulo}</strong>
        <span>{large ? <Channels record={record} /> : null}{st}<ScheduleTag record={record} compact /></span>
        {large ? <><small className={c.muted}>{formatsText(record) || "Formato a definir"}</small><AxisTag axes={axisList} id={record.values.eje} /></> : <i className={c.axisDot} data-tone={axisTone(axisList, record.values.eje)} title={axisList.find((axis) => axis.id === record.values.eje)?.values.nombre || "Sin eje"} />}
      </span>
    </button>;
  }

  if (open) return <ContentPieceView key={open.id} client={client} record={open} editable={editable} onClose={closePiece} />;

  return <div className={c.section}>
    <section className={c.workPanel} aria-labelledby="content-calendar">
      <header className={c.workHead}>
        <div><h2 id="content-calendar">Calendario de contenidos</h2>{records.some((record) => record.source === "demo") ? <span className={c.demoTag}>Incluye contenidos de ejemplo</span> : null}</div>
        <button className={buttonClass("primary", true)} disabled={!canPlan} onClick={() => setCreating({ fecha: calendarView ? state.date : "" })}>Nuevo contenido</button>
      </header>
      <div className={c.toolbar}>
        {calendarView ? <div className={c.calNavigation}><button className={buttonClass("secondary", true)} aria-label={state.view === "mes" ? "Mes anterior" : state.view === "semana" ? "Semana anterior" : "Día anterior"} onClick={() => replace({ date: shiftDate(state.date, state.view, -1) })}>‹</button><strong aria-live="polite">{title}</strong><button className={buttonClass("secondary", true)} aria-label={state.view === "mes" ? "Mes siguiente" : state.view === "semana" ? "Semana siguiente" : "Día siguiente"} onClick={() => replace({ date: shiftDate(state.date, state.view, 1) })}>›</button><button className={buttonClass("ghost", true)} onClick={() => replace({ date: todayIso() })}>Hoy</button></div>
          : <label className={c.periodSelect}>Período<select className={s.input} value={state.period} onChange={(event) => replace({ period: event.target.value })}><option value="todos">Todos los meses</option>{periods.map((period) => <option key={period} value={period}>{monthLabel(period)}</option>)}<option value="sin-fecha">Sin fecha</option></select></label>}
        <div className={s.segmented} role="group" aria-label="Vista del calendario">{CALENDAR_VIEWS.map((id) => <button key={id} type="button" aria-pressed={state.view === id} onClick={() => replace({ view: id })}>{CALENDAR_VIEW_LABEL[id]}</button>)}</div>
      </div>
      <div className={o.calFilters}>
        <div className={`${c.channelFilter} ${logos.filters}`} role="group" aria-label="Canal">{["todos", ...CONTENT_CHANNELS, ...legacyChannels].map((name) => <button key={name} type="button" aria-pressed={state.channel === name} onClick={() => replace({ channel: name })}>{name === "todos" ? <span>Todos</span> : <ChannelChip channel={name} label />}<em>{counts(name)}</em></button>)}</div>
        <label className={o.inlineField}><span>Estado</span><select className={s.input} value={state.stage} onChange={(event) => replace({ stage: event.target.value })}><option value="todos">Todos</option><optgroup label="Etapas">{CONTENT_FLOW.map((step) => <option key={step.step} value={String(step.step)}>{step.step}. {step.label}</option>)}</optgroup><optgroup label="Estados">{CONTENT_STATES.map((name) => <option key={name}>{name}</option>)}</optgroup></select></label>
        <label className={o.inlineField}><span>Buscar</span><input className={s.input} type="search" aria-label="Buscar contenido" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Título, idea o copy" /></label>
        {filtersOn ? <button type="button" className={buttonClass("ghost", true)} onClick={() => { setQuery(""); replace({ stage: "todos", axis: "todos", owner: "todos", plan: "todos", channel: "todos", query: "" }); }}>Limpiar filtros</button> : null}
      </div>
      <div className={c.calendarScroll} data-mode={state.view}>
        {state.view === "mes" ? <div className={c.calendar} role="grid" aria-label={`Calendario editorial · ${title}`}>
          {WEEKDAYS.map((day) => <div className={c.dayHeading} key={day} role="columnheader">{day}</div>)}{days.map((day) => { const list = byDate.get(day) || []; const date = new Date(`${day}T12:00:00`); return <div className={c.monthDay} key={day} data-outside={day.slice(0, 7) !== month} data-empty={!list.length} data-today={day === todayIso()} role="gridcell" aria-label={`${day}: ${list.length} contenidos`}><button className={c.dayNumber} disabled={!canPlan} onClick={() => setCreating({ fecha: day })} aria-label={`Crear contenido el ${day}`}><span>{date.getDate()}<small className={c.mobileOnly}> {date.toLocaleDateString("es-AR", { weekday: "short" })}</small></span><span aria-hidden="true">+</span></button>{list.map((record) => item(record))}</div>; })}
        </div> : state.view === "semana" ? <div className={c.agenda} style={{ gridTemplateColumns: `54px repeat(${days.length}, minmax(120px, 1fr))` }} aria-label="Agenda semanal"><div className={c.dayHeading}>Hora</div>{days.map((day) => <div className={c.dayHeading} key={day} data-today={day === todayIso()}>{new Date(`${day}T12:00:00`).toLocaleDateString("es-AR", { weekday: "short", day: "numeric" })}</div>)}<div className={c.hour}>Sin hora</div>{days.map((day) => <div className={c.hourCell} key={`undated-${day}`}>{(byDate.get(day) || []).filter((record) => !record.values.hora).map((record) => item(record))}</div>)}{hours.map((hour) => <div className={c.agendaRow} key={hour}><div className={c.hour}>{String(hour).padStart(2, "0")}:00</div>{days.map((day) => <div className={c.hourCell} key={day}>{(byDate.get(day) || []).filter((record) => record.values.hora && Number(record.values.hora.split(":")[0]) === hour).map((record) => item(record))}{canPlan ? <button className={c.addSlot} aria-label={`Crear contenido el ${day} a las ${hour}:00`} onClick={() => setCreating({ fecha: day, hora: `${String(hour).padStart(2, "0")}:00` })}>+</button> : null}</div>)}</div>)}</div>
        : state.view === "dia" ? <div className={c.dayView} aria-label="Agenda diaria">{(byDate.get(state.date) || []).length ? (byDate.get(state.date) || []).map((record) => item(record, true)) : <p className={c.empty}>Sin publicaciones para este día.</p>}{canPlan ? <button className={buttonClass("ghost", true)} onClick={() => setCreating({ fecha: state.date })}>Crear contenido el {state.date}</button> : null}</div>
        : <div className={c.rows} role="list" aria-label="Contenidos planificados">{listed.map((record) => { const st = contentState(record); return <div role="listitem" className={c.row} key={record.id}>
          <Thumb src={thumbs(record.id)} title={record.values.titulo} channel={channelsOf(record)[0]} size="sm" decorative />
          <span className={c.rowMain}><button type="button" className={c.titleButton} data-piece={record.id} onClick={() => openPiece(record)}>{record.values.titulo}</button><span className={c.cardMeta}><Channels record={record} label /><small>{formatsText(record) || "Formato a definir"}</small><AxisTag axes={axisList} id={record.values.eje} />{record.source === "demo" ? <span className={c.demoTag}>Ejemplo</span> : null}</span></span>
          <span className={c.rowState}><StagePill state={st} /><StageDots state={st} /></span>
          <span className={c.rowDate}><strong>{shortDate(record.values.fecha)}</strong><small>{record.values.hora || "Sin hora"} · {contentSchedule(record).label}</small></span>
          <span className={c.rowOwner}><small>{record.values.responsable || "Sin asignar"}</small></span>
        </div>; })}{!listed.length ? <p className={c.empty}>No hay contenidos con estos filtros.</p> : null}</div>}
      </div>
      <div className={c.legend} role="group" aria-label="Etapas">{CONTENT_FLOW.map((step) => <button type="button" key={step.step} data-step={step.step} aria-pressed={state.stage === String(step.step)} onClick={() => replace({ stage: state.stage === String(step.step) ? "todos" : String(step.step) })}><i />{step.label}</button>)}</div>
      {calendarView && undated.length ? <p className={c.empty}>{undated.length} contenidos sin fecha. <button type="button" className={c.linkButton} onClick={() => replace({ view: "lista", period: "sin-fecha" })}>Verlos en la lista</button></p> : null}
    </section>
    <ContentDemoBanner client={client} records={records} editable={canPlan} />
    {creating ? <ContentPieceForm client={client} initial={creating} axes={axisList} onClose={() => setCreating(null)} onSave={create} /> : null}
  </div>;
}
