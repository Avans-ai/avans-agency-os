"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Pencil, Shapes, Sparkles, ArrowRight, FileText, Target } from "lucide-react";
import Link from "next/link";
import { sharedAccess, axisExample, ensureSharedSaved, sharedAxisAi, sharedAttempts, updateSharedAttempts } from "../shared-cache";
import { useUnsavedChanges } from "../navigation/back";
import { OSModal } from "../overlays";
import { buttonClass } from "../ui";
import { useOsStore } from "../os-store";
import { axisFields, axisRef, axisSources, axisValidation, type AxisFields } from "./axis-sources";
import { deletePlanItem,savePlanItem } from "./mutations";
import type { KnowledgeItem, KnowledgeState } from "./types";
import type { useKnowledge } from "./use-knowledge";
import s from "./axis-studio.module.css";

type Editor={item:KnowledgeItem;revision:number;values:AxisFields;reviewed?:boolean};
const main=buttonClass("primary",true),secondary=buttonClass("secondary",true),ghost=buttonClass("ghost",true);
const labels={name:"Nombre del eje",description:"Qué vamos a contar",audience:"A quién le hablamos",insight:"Por qué vale la pena",formats:"Formatos sugeridos",piecesPerMonth:"Piezas por mes"};
const fields=Object.keys(labels) as (keyof AxisFields)[];
const groups=["Ficha","Plan de marketing"] as const;

export function AxisStudio({k,mutate,editable}:{k:KnowledgeState;mutate:ReturnType<typeof useKnowledge>["mutate"];editable:boolean}){
  const {role}=useOsStore();
  const slug=k.clientSlug;
  const trial=!!axisExample(slug);
  const delivered=trial&&sharedAccess(slug)===false&&editable;
  const canManage=editable&&!delivered&&(role==="admin"||role==="pm");
  const sources=axisSources(k,slug);
  const rows=(k.plan.modules.contenidos??[]).filter(i=>i.section==="contentAxes"&&i.axisRefs);
  const approved=rows.filter(i=>i.status==="Validado");
  const [picker,showPicker]=useState(false);
  const [selected,select]=useState<string[]>([]);
  const [editor,edit]=useState<Editor|null>(null);
  const [problem,setProblem]=useState("");
  const [message,say]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const left=sharedAttempts();
  const canGenerate=canManage&&sharedAxisAi(slug);
  const refs=editor?.item.axisRefs??[];
  const updates=refs.map(ref=>sources.find(s=>s.id===ref.id));
  const removed=updates.some(source=>!source);
  const outdated=refs.some((ref,i)=>updates[i]?.version!==ref.version);
  const needsReview=outdated&&(removed||!editor?.reviewed);
  const changed=!!editor&&(!!editor.reviewed||fields.some(f=>editor.values[f]!==editor.item.values[f]));
  const [refresh,setRefresh]=useState(false);
  useUnsavedChanges("axis-proposal",busy||changed);
  useEffect(()=>{if(refresh&&!busy)window.location.reload();},[refresh,busy]);
  if(!canGenerate&&!rows.length&&!trial)return null;
  const toggle=(id:string)=>select(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);
  function close(){if(lock.current)return;showPicker(false);edit(null);setProblem("");}
  function open(item:KnowledgeItem){
    const checked=axisFields.safeParse(item.values);
    if(!checked.success){setProblem("Revisá los datos de esta propuesta.");return;}
    setProblem("");say("");edit({item,revision:k.revision,values:checked.data});
  }
  async function generate(){
    if(lock.current||!selected.length||!canGenerate||!left)return;
    lock.current=true;setBusy(true);setProblem("");say("");
    try{
      await ensureSharedSaved();
      const response=await fetch("/api/content-workspace/"+encodeURIComponent(slug)+"/axes",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({revision:k.revision,sources:sources.filter(s=>selected.includes(s.id)).map(axisRef)}),
      });
      const result=await response.json();
      updateSharedAttempts(slug,result.remaining);
      if(!response.ok)throw Error(result.message||"No se pudieron generar los ejes.");
      if(trial&&result.example){showPicker(false);setRefresh(true);return;}
      const proposals:KnowledgeItem[]=result.items;
      if(!Array.isArray(proposals)||!proposals.length||proposals.some(i=>i.status!=="Borrador"||!i.axisRefs||axisValidation(k,i).length))
        throw Error("La propuesta está incompleta. Revisá las fuentes.");
      if(!mutate((state,ctx)=>proposals.reduce((next,item)=>savePlanItem(next,item,"contenidos",["contenidos"],ctx),state),k.revision))
        throw Error("La ficha cambió. Revisá el estado de sincronización.");
      await ensureSharedSaved();
      showPicker(false);say("Propuestas guardadas. Revisá cada eje para habilitarlo en el calendario.");
    }catch(error){setProblem(error instanceof Error?error.message:"Revisá la conexión y el cupo antes de volver a intentar.");}
    finally{lock.current=false;setBusy(false);}
  }
  async function save(mode:"draft"|"approve"|"discard"){
    if(!editor||!canManage||lock.current)return;
    const {item,revision,values}=editor;
    const parsed=axisFields.safeParse(values);
    const next:KnowledgeItem={...item,values:{...item.values,...(parsed.success?parsed.data:values)},status:mode==="approve"?"Validado":"Borrador"};
    if(mode!=="discard"){
      if(needsReview){setProblem("Revisá los cambios de las fuentes antes de guardar.");return;}
      if(outdated)next.axisRefs=updates.map(src=>axisRef(src!));
      const issues=axisValidation(k,next);
      if(issues.length){setProblem(issues.join(" "));return;}
    }
    lock.current=true;setBusy(true);setProblem("");
    try{
      const ok=mutate((state,ctx)=>mode==="discard"?deletePlanItem(state,item,"contenidos",ctx):
        savePlanItem(state,next,"contenidos",["contenidos"],ctx),revision);
      if(!ok)throw Error("No se guardó el cambio. Verificá la versión y los datos.");
      await ensureSharedSaved();
      edit(null);
      say(mode==="approve"?"Eje aprobado y disponible en Planificación.":mode==="discard"?"Propuesta descartada.":"Borrador guardado. Todavía no está disponible en el calendario.");
    }catch{setProblem("No pudimos confirmar el guardado. Revisá la sincronización antes de seguir.");}
    finally{lock.current=false;setBusy(false);}
  }
  const pending=rows.length-approved.length;
  const approvalBlocked=trial&&approved.length>0&&editor?.item.status!=="Validado";
  const root="/v2/clientes/"+slug;
  return <section className={s.studio} aria-labelledby="axis-heading" id="ejes-propuestos">
    <header className={s.head}>
      <div className={s.icon}><Shapes size={21} aria-hidden/></div>
      <div className={s.title}><h3 id="axis-heading">Ejes temáticos</h3>
        <p>{rows.length?approved.length+(approved.length===1?" aprobado · ":" aprobados · ")+pending+(pending===1?" pendiente":" pendientes"):"Convertí la información de la cuenta en temas para planificar."}</p></div>
      {canGenerate&&sources.length>0&&left>0?<button className={main} type="button" onClick={()=>{
        setProblem("");say("");select(trial?sources.map(x=>x.id):[]);showPicker(true);
      }}><Sparkles size={15} aria-hidden/> Proponer ejes con Claude</button>:null}
    </header>
    {trial?<p className={s.notice}>{delivered?"El borrador de prueba ya está en revisión interna. Los demás ejes quedan pendientes.":"Prueba con datos ficticios · Solo un eje puede pasar al calendario. La entrega termina en revisión interna."}</p>:null}
    {!sources.length?<p className={s.notice}>Para empezar, <Link href={root+"?view=ficha"}>completá la ficha</Link> o validá una decisión de estrategia.</p>:null}
    {canGenerate&&left===0?<p className={s.notice}>Sin análisis disponibles. Podés seguir editando los ejes guardados.</p>:null}
    {trial&&!rows.length&&!canGenerate?<p className={s.notice}>La generación requiere una sesión habilitada y la conexión de Claude en esta rama.</p>:null}
    {message?<p role="status" className={s.notice}>{message}</p>:null}
    {problem&&!picker&&!editor?<p role="alert">{problem}</p>:null}
    {rows.length>0?<div className={s.grid}>
      {rows.map((item,index)=>{
        const v=item.values,ok=item.status==="Validado",stale=axisValidation(k,item).length>0;
        return <article key={item.id} className={s.card} data-approved={ok} aria-label={String(v.name)}>
          <div className={s.meta}><span>{String(index+1).padStart(2,"0")}</span>
            <small>{stale?"Revisá las fuentes":ok?"Aprobado":"Por revisar"}</small></div>
          <h4>{String(v.name)}</h4><p>{String(v.description)}</p>
          <div className={s.fact}><strong>Público</strong> {String(v.audience)}</div>
          <div className={s.tags}><span>{String(v.formats)}</span><span>{String(v.piecesPerMonth)} al mes</span></div>
          {canManage&&<button className={secondary} type="button" onClick={()=>open(item)}>
            {ok?<Pencil size={14} aria-hidden/>:<ArrowRight size={14} aria-hidden/>}{ok?"Editar eje":"Revisar propuesta"}</button>}
        </article>;
      })}
    </div>:null}
    {approved.length>0&&<Link className={s.next} href={root+"/contenido?seccion=calendario"+(trial?"&pieza=PZA-PRUEBA-VIAJES":"")}>
      {delivered?"Ver pieza en revisión":trial?"Abrir borrador de prueba":"Ir a Planificación"} <ArrowRight size={16} aria-hidden/></Link>}
    {picker&&<OSModal title="Proponer ejes con Claude" titleId="axis-source-title" onClose={close} footer={<>
      <button type="button" disabled={busy} className={ghost} onClick={close}>Cancelar</button>
      <button type="button" className={main} disabled={busy||!selected.length||selected.length>12} onClick={generate}>{busy?"Preparando propuestas…":"Generar propuestas"}</button>
    </>}>
      <div className={s.form}>
        <p>Elegí hasta 12 fuentes. Claude recibe solo los textos marcados. Se usa un análisis para todas las propuestas.</p>
        {groups.map(group=>{
          const list=sources.filter(src=>src.group===group);
          return <fieldset disabled={busy} key={group}><legend>{group==="Ficha"?<FileText size={15}/>:<Target size={15}/>} {group}</legend>
            {!list.length?<p>{group==="Ficha"?"Sin respuestas disponibles.":"Sin decisiones validadas."}</p>:null}
            {list.map(src=><label className={s.source} key={src.id}><input type="checkbox" checked={selected.includes(src.id)} onChange={()=>toggle(src.id)}/>
              <span><strong>{src.label}</strong><small>{src.text}</small></span></label>)}
          </fieldset>;
        })}
        <strong>{selected.length} fuentes seleccionadas · {left} análisis disponibles</strong>
        {problem&&<p role="alert">{problem}</p>}
      </div>
    </OSModal>}
    {editor&&<OSModal title="Revisar eje temático" titleId="axis-edit-title" onClose={close} footer={<>
      <button type="button" className={ghost} disabled={busy} onClick={close}>Cancelar</button>
      {editor.item.status!=="Validado"&&<button type="button" className={secondary} disabled={busy||needsReview} onClick={()=>save("draft")}>Guardar borrador</button>}
      <button type="button" className={main} disabled={busy||approvalBlocked||needsReview} onClick={()=>save("approve")}>
        <Check size={15} aria-hidden/>{editor.item.status==="Validado"?"Guardar y aprobar cambios":"Aprobar eje"}</button>
    </>}>
      <div className={s.form}>
        <p>{approvalBlocked?"Ya hay un eje aprobado para esta prueba.":"Solo los ejes aprobados aparecen en Lineamientos y en el calendario."}</p>
        <div className={s.fields}>{fields.map(key=>{
          const update=(value:string)=>edit({...editor,values:{...editor.values,[key]:key==="piecesPerMonth"?Number(value):value}});
          return <label key={key} className={s.field}><span>{labels[key]}</span>
            {key==="piecesPerMonth"?<input disabled={busy} type="number" min={1} max={31} value={editor.values[key]||""} onChange={e=>update(e.target.value)}/>:
            key==="name"||key==="formats"?<input disabled={busy} value={editor.values[key]} onChange={e=>update(e.target.value)}/>:
            <textarea disabled={busy} value={editor.values[key]} rows={3} onChange={e=>update(e.target.value)}/>}</label>;
        })}</div>
        <details open={outdated}><summary>{outdated?"Revisá las fuentes que cambiaron":"Fuentes de esta propuesta"}</summary>
          {refs.map((ref,i)=>{
            const src=updates[i];
            return <p key={ref.id}>{src?<><strong>{src.group} · {src.label}{src.version!==ref.version?" · Actualizada":""}</strong><br/>{src.text}</>:"La fuente ya no está disponible. Generá una nueva propuesta con las fuentes actuales."}</p>;
          })}
          {outdated&&!removed&&<label className={s.source}>
            <input disabled={busy} type="checkbox" checked={!!editor.reviewed} onChange={e=>edit({...editor,reviewed:e.target.checked})}/>
            Revisé estos cambios y quiero usar las versiones actuales.
          </label>}
        </details>
        {editor.item.status!=="Validado"&&<button type="button" className={ghost} disabled={busy} onClick={()=>save("discard")}>Descartar propuesta</button>}
        {problem&&<p role="alert">{problem}</p>}
      </div>
    </OSModal>}
  </section>;
}
