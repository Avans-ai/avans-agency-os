"use client";

import { ArrowUpRight, BookmarkCheck, CheckCircle2, Compass, Eye, MessageSquareText, Shapes, Users, XCircle } from "lucide-react";
import type { ContentGuidelinesApi } from "./use-content-guidelines";
import { useModuleRecords } from "./store";
import { editorialAxes } from "./editorial-plan";
import { GUIDELINE_SECTIONS, ORIGIN_LABEL, type GuidelineSectionId } from "./content-guidelines-model";
import { CONTENT_STAGES } from "./content-workflow";
import e from "./editorial-summary.module.css";

const unique = (values:(string|undefined)[]) => Array.from(new Set(
  values.flatMap(text=>(text||"").split("\n")).map(text=>text.trim()).filter(Boolean),
));

function Points({values}:{values:string[]}) {
  if(!values.length) return null;
  return <ul className={e.points}>{values.map(text=><li key={text}>{text}</li>)}</ul>;
}

function Terms({values}:{values:string[]}) {
  return <ul className={e.terms}>{values.map(text=><li key={text}>{text}</li>)}</ul>;
}

type Subject = "estrategia" | "verbal" | "visual" | "operacion" | "aprendizajes";
type BriefProps = {guidelines:ContentGuidelinesApi;slug:string};

// Se proyectan las mismas pautas efectivas que recibe el editor de piezas.
// Ninguna vista de consulta monta los formularios ni muestra notas de aprobación.
export function EditorialSummary({guidelines:g,slug,go,canEdit}:BriefProps&{go:(subject:Subject)=>void;canEdit:boolean}){
  const { data } = useModuleRecords(slug,"contenidos",["ejes"]);
  const v=g.values;
  const axes=unique([...editorialAxes(g.plan,slug,data.ejes||[]).filter(axis=>axis.values.estado!=="Pausado").map(axis=>axis.values.nombre),v.pillars]);
  const goals=unique([v.communicationGoals,v.commercialGoals]);
  const approved=unique([v.writingRules,v.allowedWords,...g.glossary.use]);
  const excluded=unique([v.forbiddenWords,...g.glossary.avoid,v.avoidExpressions,...g.plan.rules.filter(r=>r.type==="Nunca").map(r=>r.rule)]);
  const style=unique([v.visualCriteria,v.photoStyle,v.designCriteria]);
  const voice=unique([v.tone,v.personality]);
  const hasBrief=Boolean(goals.length||v.audience||axes.length||voice.length||style.length||approved.length||excluded.length||
    v.documentation||v.visualReferences||v.glossary);
  const owners=CONTENT_STAGES.filter(stage=>["redaccion","revision-interna","diseno"].includes(stage.id)&&g.assignments[stage.id].owner);
  const action=(label:string,target:Subject)=><button type="button" className={e.focus} onClick={()=>go(target)}>{label}<ArrowUpRight size={15} aria-hidden/></button>;
  if(!hasBrief && !Object.keys(g.doc.stages).length && !g.approved.length && !v.processNotes){
    return <section className={e.blank} aria-label="Resumen editorial">
      <div className={e.symbol}><Compass size={27} aria-hidden/></div>
      <div><h3>Todavía no hay pautas editoriales</h3>
        <p>{canEdit?"Empezá por el objetivo y el público. Después podés definir el tono y los temas de la cuenta.":"Cuando el equipo defina el objetivo, el tono y los temas en el plan, los vas a ver acá."}</p>
        {canEdit && action("Definir estrategia","estrategia")}
      </div>
    </section>;
  }
  return <section className={e.brief} aria-label="Resumen editorial">
    <div className={e.grid+" "+e.overview}>
      {(goals.length>0||v.audience||axes.length>0) && <article className={e.feature}>
        <h3><Compass size={19} aria-hidden/>Objetivo y público</h3>
        {goals.length>0 && <div className={e.lead}>{goals[0]}</div>}
        {goals.length>1 && <Points values={goals.slice(1,3)}/>}
        {v.audience && <div className={e.field}><strong><Users size={15} aria-hidden/> Público objetivo</strong><p>{v.audience}</p></div>}
        {axes.length>0 && <div className={e.field}><strong><Shapes size={15} aria-hidden/> Ejes de contenido</strong><Terms values={axes.slice(0,5)}/>{axes.length>5 && <small>Y {axes.length-5} más en Estrategia</small>}</div>}
        {action(canEdit?"Editar estrategia":"Ver estrategia","estrategia")}
      </article>}
      {(voice.length>0||approved.length>0||excluded.length>0||v.glossary) && <article>
        <h3><MessageSquareText size={19} aria-hidden/>Voz de la marca</h3>
        {voice.length>0 && <p className={e.voice}>{voice.join(" · ")}</p>}
        {v.glossary && !voice.length && !approved.length && !excluded.length && <Points values={unique([v.glossary]).slice(0,3)}/>}
        {approved.length>0 && <div className={e.field}><strong><CheckCircle2 size={16} aria-hidden/> Usamos</strong><Points values={approved.slice(0,3)}/></div>}
        {excluded.length>0 && <div className={e.field} data-tone="avoid"><strong><XCircle size={16} aria-hidden/> Evitamos</strong><Points values={excluded.slice(0,3)}/></div>}
        {action(canEdit?"Editar identidad verbal":"Ver todas las reglas","verbal")}
      </article>}
      {(style.length>0||v.visualReferences||v.documentation) && <article>
        <h3><Eye size={19} aria-hidden/>Identidad visual</h3>
        <Points values={style.length?style.slice(0,3):unique([v.visualReferences,v.documentation]).slice(0,2)}/>
        {action(canEdit?"Editar criterios visuales":"Ver criterios visuales","visual")}
      </article>}
      {(owners.length>0 || v.processNotes) && <article>
        <h3><Users size={19} aria-hidden/>Equipo y validación</h3>
        {owners.length>0?<dl className={e.team}>{owners.map(stage=><div key={stage.id}><dt>{stage.label}</dt><dd>{g.assignments[stage.id].owner}</dd></div>)}</dl>:<p>{v.processNotes}</p>}
        {action(canEdit?"Editar responsables":"Ver todas las etapas","operacion")}
      </article>}
      {g.approved.length>0 && <article>
        <h3><BookmarkCheck size={19} aria-hidden/>Aprendizajes aprobados</h3>
        <Points values={unique(g.approved.map(x=>x.text)).slice(0,3)}/>
        {action("Ver aprendizajes","aprendizajes")}
      </article>}
    </div>
  </section>;
}

export function EditorialDetail({guidelines:g,section}: {guidelines:ContentGuidelinesApi;section:GuidelineSectionId}){
  const group=GUIDELINE_SECTIONS.find(x=>x.id===section)!;
  const fields=group.fields.filter(x=>g.effective[x.key]?.value?.trim());
  const never=g.plan.rules.filter(rule=>rule.type==="Nunca");
  if(!fields.length&&(section==="operation"||(section==="verbal"&&(never.length||g.glossary.avoid.length||g.glossary.use.length))))return null;
  return <section aria-label={group.label} className={e.brief}>
    {fields.length>0?<div className={e.grid}>
      {fields.map(field=>{
        const value=g.effective[field.key];
        return <article key={field.key}>
          <h3>{field.label}</h3>
          {field.list?<Points values={unique([value.value])}/>:<p>{value.value}</p>}
          {value.origin && <small>{ORIGIN_LABEL[value.origin]}</small>}
        </article>;
      })}
    </div>:<p className={e.note}>Todavía no hay pautas de {group.label.toLowerCase()} en el plan.</p>}
  </section>;
}
