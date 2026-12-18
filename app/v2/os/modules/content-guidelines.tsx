"use client";
import { sharedOpen } from "../shared-cache";

/* «Lineamientos de Contenidos»: configuración permanente de cada cliente, editable por pestañas.
 *   Estrategia (objetivos, público, pilares y ejes temáticos) · Identidad verbal (tono, reglas,
 *   glosario, palabras permitidas y prohibidas, expresiones a evitar) · Identidad visual ·
 *   Operación (quién hace y quién valida cada etapa; se aplica solo a cada contenido) ·
 *   Aprendizajes (lo que la revisión dejó pendiente; nada cambia sin aprobación de un PM).
 * Los campos vacíos usan el Plan de Marketing, la Ficha o las notas anteriores, siempre rotulados
 * con su origen. No es un repositorio de documentos ni de pedidos de material. */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { canEditDiscovery } from "../discovery/permissions";
import { planBlueprints } from "../knowledge/blueprints";
import { glossaryOf } from "../knowledge/profile-model";
import { newSource } from "../knowledge/sources";
import type { KnowledgeItem } from "../knowledge/types";
import { useKnowledge } from "../knowledge/use-knowledge";
import type { OsClient } from "../os-data";
import { useOsStore } from "../os-store";
import { Badge, buttonClass } from "../ui";
import { CONTENT_DEMO_LABEL } from "./content-demo";
import { GUIDELINE_SOURCE_LABEL, type GuidelineSources } from "./content-guideline-check";
import { formatDateTime, Panel, StatusBadge } from "./module-ui";
import { useUnsavedChanges } from "../navigation/back";
import s from "../os.module.css";
import { AxisEditor } from "./content-plan";
import { GUIDELINE_FIELD_LABEL, GUIDELINE_SECTIONS, LEARNING_LABEL, ORIGIN_LABEL, type ContentLearning, type GuidelineSectionId, type StageConfig } from "./content-guidelines-model";
import { CONTENT_STAGES, STAGE_ROLE_LABEL, type ContentStageId } from "./content-workflow";
import { useModuleRecords } from "./store";
import type { ModuleRecord } from "./types";
import o from "./content-ops.module.css";
import { ServiceGuidelines } from "./service-guidelines";
import m from "./modules.module.css";
import c from "./content.module.css";

import { contentRules, EDITORIAL_FIELDS, useContentGuidelines, useContentGuidelinesDoc } from "./use-content-guidelines";
export { EDITORIAL_FIELDS, contentRules, useContentGuidelines, type ContentRule } from "./use-content-guidelines";
const lines = (value = "") => value.split(/\n|·/).map((item) => item.trim()).filter(Boolean);
export const planHref = (slug: string) => `/v2/clientes/${slug}?view=plan#plan-contenidos`;
const NOTES_ORIGIN = "content-guidelines-notes";

/** Fuentes de la revisión de lineamientos sin IA: glosario de la Ficha + don'ts del Plan + notas anteriores guardadas. */
export function useGuidelineCheckSources(client: OsClient): GuidelineSources {
  const { k } = useKnowledge(client);
  const notes = useContentGuidelines(client);
  return useMemo(() => {
    const glossary = glossaryOf(k);
    return {
      avoid: glossary.avoid,
      use: glossary.use,
      donts: [
        ...contentRules(k).filter((rule) => rule.type === "Nunca").map((rule) => ({ text: rule.rule, examples: rule.examples, source: "plan" as const })),
        ...(notes.own ? lines(notes.saved.values.donts).map((text) => ({ text, source: "notes" as const })) : []),
      ],
    };
  }, [k, notes.own, notes.saved.values.donts]);
}

function itemValue(item: KnowledgeItem, fieldKey: string) {
  const value = item.values[fieldKey];
  if (value === null || value === undefined || value === "") return "";
  return Array.isArray(value) ? value.join(" · ") : String(value);
}


type TabId = "estrategia" | "verbal" | "visual" | "operacion" | "aprendizajes";
const TABS: { id: TabId; label: string; section?: GuidelineSectionId }[] = [
  { id: "estrategia", label: "Estrategia", section: "strategy" },
  { id: "verbal", label: "Identidad verbal", section: "verbal" },
  { id: "visual", label: "Identidad visual", section: "visual" },
  { id: "operacion", label: "Operación", section: "operation" },
  { id: "aprendizajes", label: "Aprendizajes" },
];

export function ContentGuidelines({ client }: { client: OsClient }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const guidelines = useContentGuidelinesDoc(client);
  const requested = params.get("tab");
  const tab: TabId = TABS.some((item) => item.id === requested) ? requested as TabId : "estrategia";
  const pending = guidelines.learnings.filter((item) => item.status === "pendiente").length;
  function go(id: TabId) {
    const next = new URLSearchParams(params.toString());
    next.set("area", "lineamientos");
    if (id === "estrategia") next.delete("tab"); else next.set("tab", id);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }
  const section = TABS.find((item) => item.id === tab)?.section;
  return <div className={o.guidelines}>
    <header className={o.guideHead}>
      <div><h2>Lineamientos de Contenidos</h2><p className={o.muted}>Configuración permanente de {client.name}. La IA, la revisión inteligente y cada contenido usan estos datos. {guidelines.doc.revision ? `Revisión ${guidelines.doc.revision} · ${guidelines.doc.updatedBy} · ${formatDateTime(guidelines.doc.updatedAt)}` : "Todavía sin cambios guardados: se muestran los datos de otras fuentes con su origen."}</p></div>
      <span className={o.tag}>{sharedOpen() ? "Lineamientos compartidos" : "Guardado en este navegador"}</span>
    </header>
    <nav className={o.guideTabs} aria-label="Secciones de lineamientos">{TABS.map((item) => <button key={item.id} type="button" aria-pressed={tab === item.id} onClick={() => go(item.id)}>{item.label}{item.id === "aprendizajes" && pending ? <em>{pending}</em> : null}</button>)}</nav>
    {section ? <SectionForm key={`${section}-${guidelines.doc.revision}-${guidelines.hydrated}`} section={section} guidelines={guidelines} /> : null}
    {tab === "estrategia" ? <AxesManager client={client} editable={guidelines.canEditValues} /> : null}
    {tab === "verbal" ? <FichaGlossary client={client} /> : null}
    {tab === "operacion" ? <StagesForm key={`stages-${guidelines.doc.revision}-${guidelines.hydrated}`} client={client} guidelines={guidelines} /> : null}
    {tab === "aprendizajes" ? <LearningsPanel guidelines={guidelines} /> : null}
    {tab === "estrategia" ? <PlanReference client={client} /> : null}
    {guidelines.doc.history.length ? <details className={o.card}><summary className={o.summary}>Historial de cambios · {guidelines.doc.history.length}</summary><ol className={o.plainList}>{guidelines.doc.history.map((entry) => <li key={`${entry.revision}-${entry.at}`}>Revisión {entry.revision} · {entry.actor} · {formatDateTime(entry.at)} · {entry.text}</li>)}</ol></details> : null}
    {tab === "operacion" ? <details className={c.serviceMore}><summary>Alcance, procedimientos y criterios del servicio</summary><ServiceGuidelines client={client} serviceId="contenidos" /></details> : null}
  </div>;
}

type Api = ReturnType<typeof useContentGuidelinesDoc>;
function SectionForm({ section, guidelines }: { section: GuidelineSectionId; guidelines: Api }) {
  const def = GUIDELINE_SECTIONS.find((item) => item.id === section)!;
  const [initial] = useState(() => Object.fromEntries(def.fields.map((field) => [field.key, guidelines.doc.values[field.key] || ""])));
  const [values, setValues] = useState(initial);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  useUnsavedChanges(`content-guidelines:${section}`, dirty);
  const editable = guidelines.canEditValues;
  function submit(event: FormEvent) {
    event.preventDefault();
    guidelines.save({ values });
  }
  return <form className={o.card} onSubmit={submit} aria-labelledby={`guide-${section}`}>
    <header className={o.cardHead}><div><h3 id={`guide-${section}`}>{def.label}</h3><p className={o.muted}>{def.description}</p></div>{editable ? <button type="submit" className={buttonClass("primary", true)} disabled={!dirty}>Guardar {def.label.toLowerCase()}</button> : <span className={o.tag}>Solo lectura para tu rol</span>}</header>
    <div className={o.guideFields}>{def.fields.map((field) => {
      const effective = guidelines.effective[field.key];
      const fallback = !values[field.key].trim() && effective?.origin && effective.origin !== "lineamientos" ? effective : null;
      return <div key={field.key} className={o.guideField}>
        <label htmlFor={`guide-${field.key}`}>{field.label}</label>
        {editable ? <textarea id={`guide-${field.key}`} className={s.input} rows={field.list ? 4 : 3} maxLength={4000} value={values[field.key]} placeholder={fallback ? fallback.value : field.hint} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} /> : <p className={o.copyRead}>{effective?.value || "Sin definir"}</p>}
        {field.hint ? <small className={o.hint}>{field.hint}</small> : null}
        {fallback ? <small className={o.origin} data-origin={fallback.origin || ""}>Vigente desde {ORIGIN_LABEL[fallback.origin!]}{editable ? <> · <button type="button" className={c.linkButton} onClick={() => setValues({ ...values, [field.key]: fallback.value })}>Copiar para editar</button></> : null}</small> : effective?.origin === "lineamientos" ? <small className={o.origin} data-origin="lineamientos">Definido en Lineamientos</small> : null}
      </div>;
    })}</div>
  </form>;
}

function AxesManager({ client, editable }: { client: OsClient; editable: boolean }) {
  const { data } = useModuleRecords(client.slug, "contenidos", ["ejes", "piezas", "planes", "ideas"]);
  const [open, setOpen] = useState<ModuleRecord | "new" | null>(null);
  const axes = (data.ejes || []).filter((item) => item.client === client.slug);
  return <section className={o.card} aria-labelledby="guide-axes">
    <header className={o.cardHead}><div><h3 id="guide-axes">Ejes temáticos</h3><p className={o.muted}>Cada contenido se asocia a un eje. Son permanentes: se pausan, no se borran.</p></div>{editable ? <button type="button" className={buttonClass("secondary", true)} onClick={() => setOpen("new")}>Nuevo eje temático</button> : null}</header>
    {axes.length ? <ul className={o.stageTable}>{axes.map((axis) => <li key={axis.id} className={o.stageRow}>
      <span><strong>{axis.values.nombre}</strong><br /><small className={o.muted}>{axis.values.objetivo || axis.values.descripcion || "Sin objetivo"}</small></span>
      <span><small className={o.muted}>{axis.values.perfil || axis.values.icp || "Público a definir"} · {(data.piezas || []).filter((piece) => piece.values.eje === axis.id).length} contenidos</small></span>
      <span className={o.actions}><StatusBadge status={axis.values.estado} />{editable ? <button type="button" className={buttonClass("ghost", true)} onClick={() => setOpen(axis)}>Editar</button> : null}</span>
    </li>)}</ul> : <p className={o.empty}>Todavía no hay ejes temáticos.</p>}
    {open ? <AxisEditor client={client} refs={data} record={open === "new" ? undefined : open} initial={{ estado: "Activo" }} onClose={() => setOpen(null)} /> : null}
  </section>;
}

function FichaGlossary({ client }: { client: OsClient }) {
  const { k } = useKnowledge(client);
  const glossary = glossaryOf(k);
  return <section className={o.card} aria-labelledby="guide-ficha">
    <header className={o.cardHead}><div><h3 id="guide-ficha">Glosario de la Ficha del cliente</h3><p className={o.muted}>También lo usa la revisión inteligente. Se edita en la Ficha.</p></div><Link className={buttonClass("ghost", true)} href={`/v2/clientes/${client.slug}?view=ficha&ficha=glosario`}>Ver en la Ficha</Link></header>
    <div className={c.dosDonts}>
      <div><h4 className={c.eyebrow}>Palabras que usamos</h4>{glossary.use.length ? <ul data-tone="do">{glossary.use.map((word) => <li key={word}>{word}</li>)}</ul> : <p className={o.muted}>Sin palabras definidas.</p>}</div>
      <div><h4 className={c.eyebrow}>Palabras que evitamos</h4>{glossary.avoid.length ? <ul data-tone="dont">{glossary.avoid.map((word) => <li key={word}>{word}</li>)}</ul> : <p className={o.muted}>Sin palabras definidas.</p>}</div>
    </div>
  </section>;
}

function StagesForm({ client, guidelines }: { client: OsClient; guidelines: Api }) {
  const [initial] = useState(() => Object.fromEntries(CONTENT_STAGES.map((stage) => [stage.id, { owner: guidelines.doc.stages[stage.id]?.owner || "", validators: guidelines.doc.stages[stage.id]?.validators || "" }])) as Record<ContentStageId, StageConfig>);
  const [stages, setStages] = useState(initial);
  const dirty = JSON.stringify(stages) !== JSON.stringify(initial);
  useUnsavedChanges("content-guidelines:stages", dirty);
  const editable = guidelines.canEditStages;
  const people = Array.from(new Set([client.owner, ...client.team.map((member) => member.name), `Cliente · ${client.name}`, ...client.contacts.map((contact) => `Cliente · ${contact.name}`)].filter(Boolean)));
  return <form className={o.card} onSubmit={(event) => { event.preventDefault(); guidelines.save({ stages }); }} aria-labelledby="guide-stages">
    <header className={o.cardHead}><div><h3 id="guide-stages">Responsables y validadores por etapa</h3><p className={o.muted}>Se aplican solos a cada contenido al crearlo y en cada paso. El cliente puede ser responsable o validador. Solo un PM o administrador los cambia.</p></div>{editable ? <button type="submit" className={buttonClass("primary", true)} disabled={!dirty}>Guardar responsables</button> : <span className={o.tag}>Solo lectura para tu rol</span>}</header>
    <ol className={o.stageTable}>{CONTENT_STAGES.map((stage, index) => {
      const current = guidelines.assignments[stage.id];
      return <li key={stage.id} className={o.stageRow}>
        <span><strong>{index + 1}. {stage.label}</strong><br /><small className={o.muted}>{STAGE_ROLE_LABEL[stage.role]} · {stage.does}</small></span>
        {editable ? <label>Responsable<select className={s.input} value={stages[stage.id].owner} onChange={(event) => setStages({ ...stages, [stage.id]: { ...stages[stage.id], owner: event.target.value } })}><option value="">Según el equipo ({current.configured ? "—" : current.owner || "sin asignar"})</option>{Array.from(new Set([...people, stages[stage.id].owner].filter(Boolean))).map((person) => <option key={person}>{person}</option>)}</select></label> : <span>{current.owner || "Sin asignar"}{current.configured ? "" : <small className={o.muted}> · según el equipo</small>}</span>}
        {editable ? <label>Validadores (separados por coma)<input className={s.input} value={stages[stage.id].validators} maxLength={400} onChange={(event) => setStages({ ...stages, [stage.id]: { ...stages[stage.id], validators: event.target.value } })} placeholder="Opcional" /></label> : <span><small className={o.muted}>{current.validators.join(", ") || "Sin validadores adicionales"}</small></span>}
      </li>;
    })}</ol>
    <p className={o.muted}>Las etapas siguen siempre este orden: ninguna se saltea. Los permisos de cada rol (quién puede aprobar o pedir cambios) son los del rol del usuario.</p>
  </form>;
}

function LearningsPanel({ guidelines }: { guidelines: Api }) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const groups: { title: string; items: ContentLearning[] }[] = [
    { title: "Pendientes de revisión", items: guidelines.learnings.filter((item) => item.status === "pendiente") },
    { title: "Aprobados (la IA los usa como contexto)", items: guidelines.learnings.filter((item) => item.status === "aprobado" || item.status === "aplicado") },
    { title: "Descartados", items: guidelines.learnings.filter((item) => item.status === "descartado") },
  ];
  return <section className={o.card} aria-labelledby="guide-learnings">
    <header className={o.cardHead}><div><h3 id="guide-learnings">Aprendizajes</h3><p className={o.muted}>Surgen al resolver observaciones de la revisión inteligente. Ningún aprendizaje cambia los lineamientos sin la aprobación de un PM o administrador.</p></div></header>
    {groups.map((group) => group.items.length ? <div key={group.title} className={o.findingGroup}><h4>{group.title} · {group.items.length}</h4><ul>{group.items.map((item) => <li key={item.id} className={o.learning} data-status={item.status}>
      <div className={o.findingHead}><strong>{LEARNING_LABEL[item.kind]}</strong><span className={o.tag}>{item.status}</span>{item.contentTitle ? <small className={o.muted}>{item.contentTitle}</small> : null}</div>
      <p className={o.copyRead}>{item.text}</p>
      <small className={o.muted}>{item.actor} · {formatDateTime(item.at)}{item.rule ? ` · Regla: ${item.rule}` : ""}{item.decidedBy ? ` · Decidió ${item.decidedBy} (${formatDateTime(item.decidedAt || "")})${item.decisionNote ? `: ${item.decisionNote}` : ""}` : ""}{item.appliedRevision ? ` · Aplicado en la revisión ${item.appliedRevision}` : ""}</small>
      {guidelines.canDecide && item.status === "pendiente" ? <div className={o.actions}><input className={s.input} aria-label="Nota de la decisión" value={notes[item.id] || ""} onChange={(event) => setNotes({ ...notes, [item.id]: event.target.value })} placeholder="Nota (opcional)" /><button type="button" className={buttonClass("primary", true)} onClick={() => guidelines.decide(item.id, "aprobado", notes[item.id])}>Aprobar</button><button type="button" className={buttonClass("ghost", true)} onClick={() => guidelines.decide(item.id, "descartado", notes[item.id])}>Descartar</button></div> : null}
      {guidelines.canDecide && item.status === "aprobado" && item.kind === "lineamiento" ? <div className={o.actions}><select className={s.input} aria-label="Campo de los lineamientos" value={fields[item.id] || ""} onChange={(event) => setFields({ ...fields, [item.id]: event.target.value })}><option value="">Elegí dónde aplicarlo…</option>{Object.entries(GUIDELINE_FIELD_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button type="button" className={buttonClass("secondary", true)} disabled={!fields[item.id]} onClick={() => guidelines.applyLearning(item.id, fields[item.id])}>Aplicar a los lineamientos</button></div> : null}
    </li>)}</ul></div> : null)}
    {!guidelines.learnings.length ? <p className={o.empty}>Todavía no hay aprendizajes registrados.</p> : null}
  </section>;
}

/** Referencia de solo lectura: la parte de Contenidos del Plan de Marketing y las notas anteriores. */
function PlanReference({ client }: { client: OsClient }) {
  const { role } = useOsStore();
  const { k, editable, mutate } = useKnowledge(client);
  const notes = useContentGuidelines(client);
  const items = k.plan.modules.contenidos || [];
  const rules = contentRules(k);
  const sections = planBlueprints.filter((bp) => bp.service === "contenidos" && bp.id !== "contentRules");
  const canPropose = editable && canEditDiscovery(role, client);
  const notesText = EDITORIAL_FIELDS.filter(([id]) => notes.saved.values?.[id]).map(([id, label]) => `${label}: ${notes.saved.values[id]}`).join("\n\n");
  const proposed = k.sources.find((source) => source.metadata?.origin === NOTES_ORIGIN && source.rawText === notesText);
  const previous = EDITORIAL_FIELDS.filter(([id]) => notes.values[id]);
  function proposeNotes() {
    if (!canPropose || !notesText) return;
    mutate((state, ctx) => state.sources.some((source) => source.metadata?.origin === NOTES_ORIGIN && source.rawText === notesText) ? state : {
      ...state,
      sources: [...state.sources, { ...newSource(client.slug, ctx), type: "document", title: "Notas operativas anteriores · Contenidos", rawText: notesText, status: "needs-review", metadata: { origin: NOTES_ORIGIN }, notes: "Lineamientos editoriales guardados antes en Contenidos. Revisalos y proponé los cambios al Plan de Marketing.", impactedModules: ["Plan de Marketing"] }],
      audit: [...state.audit, { id: `audit-${ctx.at}`, at: ctx.at, actor: ctx.actor, action: "Notas operativas anteriores de Contenidos enviadas a Documentos para proponer al Plan" }],
    });
  }
  const card = (id: string, label: string, body: React.ReactNode, wide = false) => <article className={c.guide} data-wide={wide || undefined} key={id}><h3>{label}</h3>{body}</article>;
  return <details className={o.card}><summary className={o.summary}>Referencia: Plan de Marketing{previous.length ? " y notas anteriores" : ""}</summary>
    <Panel title="Contenidos en el Plan de Marketing" id="content-plan-consult" description="Consulta. Lo que no se defina arriba se toma de acá, rotulado con su origen." actions={<><Badge tone="stone">Vista de consulta</Badge><Link className={buttonClass("secondary", true)} href={planHref(client.slug)}>Editar en el Plan de Marketing</Link></>}>
      <div className={c.guides}>
        {sections.map((bp) => {
          const own = items.filter((item) => item.section === bp.id);
          return card(bp.id, bp.label, own.length ? <ul className={c.planList}>{own.map((item) => <li key={item.id}>
            <strong>{itemValue(item, bp.fields[0].key) || "Sin título"}</strong>
            {bp.fields.slice(1).filter((field) => field.kind !== "relations" && itemValue(item, field.key)).map((field) => <span key={field.key}><em>{field.label}:</em> {itemValue(item, field.key)}</span>)}
            <small>{item.status}{item.demo ? " · demostración" : ""}</small>
          </li>)}</ul> : <p className={c.muted}>Todavía no se cargó en el Plan de Marketing.</p>, bp.id === "contentAxes");
        })}
      </div>
      {rules.length ? <div className={c.dosDonts} style={{ padding: 16 }}>
        {(["Siempre", "Nunca"] as const).map((type) => <div key={type}><h3 className={c.eyebrow}>{type === "Siempre" ? "Qué hacer siempre" : "Qué evitar"}</h3><ul data-tone={type === "Siempre" ? "do" : "dont"}>{rules.filter((rule) => rule.type === type).map((rule) => <li key={rule.id}>{rule.rule}{rule.basis ? <small className={c.muted}> · {rule.basis}</small> : null}</li>)}</ul></div>)}
      </div> : null}
      <div className={m.panelFoot}>{"Los don'ts del Plan ("}{GUIDELINE_SOURCE_LABEL.plan}{") se controlan en la revisión inteligente."}</div>
    </Panel>
    {previous.length ? <Panel title={notes.demo ? "Lineamientos de demostración anteriores" : "Notas operativas anteriores"} id="content-previous-notes" description="Se conservan en solo lectura." actions={notes.demo ? <span className={c.demoTag}>{CONTENT_DEMO_LABEL}</span> : canPropose ? (proposed ? <Link className={buttonClass("ghost", true)} href={`/v2/clientes/${client.slug}?view=documentos`}>Ver en Documentos</Link> : <button type="button" className={buttonClass("secondary", true)} onClick={proposeNotes}>Proponer al Plan de Marketing</button>) : undefined}>
      <div className={c.guides}>{previous.map(([id, label]) => card(id, label, <p>{notes.values[id]}</p>, id === "objetivos" || id === "dos" || id === "donts"))}</div>
    </Panel> : null}
  </details>;
}
