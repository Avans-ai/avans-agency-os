"use client";

import { useState } from "react";
import {
  BookOpen, ChartNoAxesCombined, ChevronDown, Compass, Crosshair, Lightbulb,
  MessagesSquare, Network, Pencil, Plus, Route, Shapes, Target, type LucideIcon,
} from "lucide-react";
import { buttonClass } from "../ui";
import { type Blueprint } from "./blueprints";
import { planCoverage, sitemapTree, type visiblePlan } from "./plan";
import { ItemDetails, referenceOptions } from "./shared-ui";
import type { KnowledgeItem, KnowledgeState } from "./types";
import b from "./plan-cards.module.css";

type Chapter = ReturnType<typeof visiblePlan>[number];
type Topic = { icon: LucideIcon; question: string; main: string; sub?: string };
const topics: Record<string,Topic> = {
  positioning: { icon: Crosshair, question:"¿Por qué nos elegirían frente a otras opciones?", main:"statement", sub:"audience" },
  story: { icon: BookOpen, question:"¿Qué frase y qué historia queremos que recuerden?", main:"claim", sub:"storytelling" },
  objectives: { icon: Target, question:"¿Qué cambio buscamos y cómo vamos a medirlo?", main:"statement", sub:"indicator" },
  channels: { icon: Network, question:"¿Qué función cumple cada canal en la decisión de compra?", main:"channel", sub:"action" },
  insight: { icon: Lightbulb, question:"¿Qué necesidad del público explica su comportamiento?", main:"tension" },
  voice: { icon: MessagesSquare, question:"¿Cómo habla la marca y qué expresiones evita?", main:"sound", sub:"attributes" },
  contentAxes: { icon: Shapes, question:"¿Qué temas vamos a tratar y con qué frecuencia?", main:"name", sub:"formats" },
  contentRules: { icon: Compass, question:"¿Qué tiene que hacer siempre el equipo y qué debe evitar?", main:"rule", sub:"type" },
  contentKpis: { icon: ChartNoAxesCombined, question:"¿Qué indicador vamos a seguir y qué aprendimos?", main:"indicator", sub:"learning" },
};
const decisionId = (chapter:Chapter, bp:Blueprint) => "decision-" + chapter.service + "-" + bp.id;

export function StrategyProgress({chapter}:{chapter:Chapter}) {
  const coverage = planCoverage(chapter.items,chapter.service);
  const ready = coverage.filter(c=>c.complete).length;
  const inProgress = coverage.filter(c=>c.loaded && !c.complete).length;
  const blank = coverage.length-ready-inProgress;
  return (
    <div className={b.progress} role="group" aria-label="Avance de la estrategia">
      <div className={b.caption}>
        <strong>{ready} de {coverage.length} áreas validadas</strong>
        <span>{inProgress ? inProgress+" en revisión" : null}{inProgress && blank ? " · " : null}{blank ? blank+" por definir" : null}</span>
      </div>
      <div className={b.track}>
        {chapter.blueprints.map(bp=>{
          const c=coverage.find(row=>row.id===bp.id);
          const description=bp.label+" · "+(c?.complete?"Validado":c?.loaded?"En revisión":"Por definir");
          return <a key={bp.id} href={"#"+decisionId(chapter,bp)} title={description} aria-label={description}
            data-state={c?.complete?"complete":c?.loaded?"started":"empty"}/>;
        })}
      </div>
    </div>
  );
}

type Actions = {
  onEdit?: (bp:Blueprint, item?:KnowledgeItem)=>void;
  onRemove?: (item:KnowledgeItem)=>void;
};

function Decision({bp,item,k,onEdit,onRemove}:{bp:Blueprint;item:KnowledgeItem;k:KnowledgeState}&Actions){
  const [expanded,setExpanded]=useState(false);
  const topic=topics[bp.id];
  const primaryKey=[topic?.main,...bp.fields.filter(f=>f.kind!=="relations").map(f=>f.key)].find(key=>key && String(item.values[key]??"").trim());
  const main=primaryKey && String(item.values[primaryKey]);
  const sub=topic?.sub && topic.sub!==primaryKey && item.values[topic.sub];
  const label=bp.fields.find(f=>f.key===topic?.sub)?.label;
  const references=(ids:string[],kind:"discovery"|"findings")=>{
    if(!ids.length) return [];
    const options=referenceOptions(k,kind);
    return ids.map(id=>options.find(opt=>opt.id===id)?.label).filter(Boolean);
  };
  const sources=expanded?[...references(item.discoveryRefs,"discovery"),...references(item.findingIds,"findings")]:[];
  return <article className={b.decision}>
    <div className={b.caption}>
      <span className={b.state} data-ready={item.status==="Validado"}>{item.status}{item.demo?" · DEMO":""}</span>
      {onEdit && <button type="button" className={b.edit} onClick={()=>onEdit(bp,item)}><Pencil size={14} aria-hidden/> Editar</button>}
    </div>
    <p className={b.major} data-open={expanded}>{main||item.notes||"Decisión en preparación"}</p>
    {sub ? <p className={b.minor} data-open={expanded}>{label && <strong>{label} · </strong>}{String(sub)}</p> : null}
    <button type="button" className={b.disclosure} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {expanded?"Ocultar detalle":"Ver detalle"} <ChevronDown size={15} aria-hidden/>
    </button>
    {expanded && <div className={b.detail}>
      <ItemDetails item={item} bp={{...bp,fields:bp.fields.filter(f=>f.key!==primaryKey && (!sub||f.key!==topic?.sub))}} k={k}/>
      {sources.length>0 && <p><strong>Fundamentos</strong> · {sources.join(" · ")}</p>}
      {onRemove && <button type="button" className={buttonClass("ghost",true)} onClick={()=>onRemove(item)}>Quitar</button>}
    </div>}
  </article>;
}

export function PlanCards({chapter,k,sections,onEdit,onRemove}:{chapter:Chapter;k:KnowledgeState;sections?:string[]}&Actions){
  return <div className={b.box}>
    <div className={b.grid}>
      {chapter.blueprints.filter(bp=>!sections||sections.includes(bp.id)).map((bp)=>{
        const rows=chapter.items.filter(row=>row.section===bp.id);
        const topic=topics[bp.id];
        const Icon=topic?.icon??Route;
        return <section className={b.block} key={bp.id} id={decisionId(chapter,bp)} data-topic={bp.id}
          aria-labelledby={decisionId(chapter,bp)+"-title"}>
          <div className={b.top}>
            <span className={b.icon}><Icon size={20} strokeWidth={1.8} aria-hidden/></span>
            <h4 id={decisionId(chapter,bp)+"-title"}>{bp.label}</h4>
            {onEdit && <button type="button" className={b.add} aria-label="+ Agregar" title={"Agregar · "+bp.label}
              aria-describedby={decisionId(chapter,bp)+"-title"} onClick={()=>onEdit(bp)}><Plus size={18} aria-hidden/></button>}
          </div>
          {!rows.length && <p className={b.question}>{topic?.question || bp.methodology || bp.fields.filter(f=>f.required).map(f=>f.label).slice(0,3).join(" · ") || "Pendiente de definición"}</p>}
          {bp.methodology && (!!rows.length||topic) && <details className={b.method}><summary>Metodología</summary><p>{bp.methodology}</p></details>}
          {bp.id==="sitemap" && rows.length>0 && <ul className={b.tree}>
            {sitemapTree(chapter.items).map(({item,depth})=><li key={item.id} style={{marginLeft:Math.min(depth,8)*12}}>
              {String(item.values.name || "Página sin nombre")} · {String(item.values.type||"")}
            </li>)}
          </ul>}
          {rows.map(item=><Decision key={item.id} item={item} k={k} bp={bp} onEdit={onEdit} onRemove={onRemove}/>)}
        </section>;
      })}
    </div>
  </div>;
}
