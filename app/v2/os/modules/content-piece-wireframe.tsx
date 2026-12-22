"use client";

import {useEffect, useRef, useState} from "react";
import {ChevronDown, Layers3, ScanEye, Sparkles, Undo2} from "lucide-react";
import {sharedAttempts, sharedOpen, sharedSketchAi, sharedAxisAi, axisExample} from "../shared-cache";
import {useOsStore} from "../os-store";
import {previewActor} from "../preview-roles";
import {useUnsavedChanges} from "../navigation/back";
import {buttonClass} from "../ui";
import s from "../os.module.css";
import {SHAPE_LABEL, channelCopy, formatAspect, formatShape} from "./content-channels";
import {baseWireframe, wireframeFor, type Wireframe, type WireframeFrame} from "./content-wireframe";
import {LAYOUTS, MOTIFS, composition, layoutNames, type Layout} from "./sketch-layout";
import {SketchCanvas,SketchText} from "./sketch-canvas";
import type {ModuleRecord} from "./types";
import type {AiRunEntry} from "./use-content-operations";
import type {ContentGuidelinesApi} from "./use-content-guidelines";
import type {useContentAi} from "./use-content-ai";
import o from "./content-ops.module.css";
import w from "./sketch.module.css";

const kinds={single:"imagen",carousel:"lamina",story:"pantalla",video:"escena"} as const;
const labels={imagen:"Imagen",lamina:"Lámina",pantalla:"Pantalla",escena:"Escena"};
const primary=buttonClass("primary",true), secondary=buttonClass("secondary",true), ghost=buttonClass("ghost",true);

export function WireframeEditor({record,preferred,channels,formats,editable,guidelines,ai,onSave,onLog,onDirty,onPreview,onChannel,copyDirty}:{
  record:ModuleRecord;preferred:string;channels:string[];formats:Record<string,string>;editable:boolean;guidelines:ContentGuidelinesApi;
  ai:ReturnType<typeof useContentAi>;onSave:(wireframe:Wireframe,entry?:AiRunEntry)=>unknown;onDirty:(dirty:boolean)=>void;
  onLog:(entry:AiRunEntry)=>unknown;onPreview:(draft:Wireframe|null)=>void;onChannel:(channel:string)=>void;copyDirty:boolean;
}){
  const {role}=useOsStore();
  const withFormat=channels.filter(name=>formats[name]);
  const [draft,setLocal]=useState<Wireframe|null>(null);
  const [undo,setUndo]=useState<{draft:Wireframe|null;entry?:AiRunEntry}|null>(null);
  const [aiEntry,setAiEntry]=useState<AiRunEntry>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [include,setInclude]=useState(true);
  const inflight=useRef<AbortController|null>(null);
  useEffect(()=>()=>{inflight.current?.abort()},[]);
  const channel=draft?.channel||(withFormat.includes(preferred)?preferred:withFormat[0]||"");
  const format=formats[channel]||"";
  const saved=wireframeFor(record.values,channel,format);
  const actor=previewActor(role);
  const shown=draft||saved||(editable&&channel&&format?baseWireframe({
    values:{...record.values,copy:channelCopy(record.values,channel)},channel,format,
    visual:{photoStyle:guidelines.values.photoStyle,designCriteria:guidelines.values.designCriteria},at:record.updatedAt,by:actor,
  }):null);
  const trial=sharedSketchAi(record.client);
  const needsAxes=axisExample(record.client)&&sharedAxisAi(record.client);
  const left=sharedAttempts();
  const ready=trial?left>0:!!ai.status?.configured&&!axisExample(record.client);
  const regenerate=!!(saved||draft);
  useUnsavedChanges("content-wireframe:"+record.id,!!draft||busy);

  function setDraft(value:Wireframe|null){
    setLocal(value);onDirty(!!value);onPreview(value);setError("");
  }
  function changeChannel(value:string){
    if(draft||busy)return;
    setUndo(null);setError("");setNotice("");onChannel(value);
  }
  function patchFrame(index:number,patch:Partial<WireframeFrame>){
    if(!shown||busy||!editable)return;
    setNotice("");setUndo(null);
    setDraft({...shown,by:actor,source:"manual",frames:shown.frames.map((frame,i)=>i===index?{...frame,...composition(frame,i,shown.frames.length),...patch}:frame)});
  }
  function generateBase(){
    if(!shown||!editable||busy)return;
    setUndo({draft,entry:aiEntry});
    const frames=shown.frames.map((f,i)=>{
      const current=composition(f,i,shown.frames.length);
      return {...f,...current,layout:(regenerate||sharedOpen())?LAYOUTS[(LAYOUTS.indexOf(current.layout)+1)%LAYOUTS.length]:current.layout};
    });
    setDraft({...shown,source:regenerate?"manual":"base",by:actor,generatedAt:new Date().toISOString(),frames});
    setNotice("Distribución manual. Revisala antes de guardar.");
  }
  async function generateAi(){
    if(!editable||!ready||!channel||!format||copyDirty||inflight.current)return;
    const controller=new AbortController();
    inflight.current=controller;
    setBusy(true);onDirty(true);setError("");setNotice("");
    const previous=draft||saved;
    let applied=false;
    try{
      const {result,meta}=await ai.wireframe(record,channel,format,previous,include,controller.signal);
      if(controller.signal.aborted)return;
      const shape=formatShape(format);
      if(!result?.frames?.length||result.frames.length>20||(previous&&previous.frames.length!==result.frames.length)||
        (shape==="single"&&result.frames.length!==1))throw Error("La propuesta llegó incompleta.");
      const frames=result.frames.map((frame,i)=>{
        if(!frame.layout||!LAYOUTS.includes(frame.layout)||!frame.motif||!MOTIFS.includes(frame.motif))
          throw Error("La propuesta no tiene una composición válida.");
        // Preservar los textos, el orden, las indicaciones y los tiempos, incluso sin guardar.
        const prior=previous?.frames[i];
        if(prior)return {...prior,layout:frame.layout,motif:frame.motif};
        return {id:"f"+(i+1),kind:kinds[shape],title:frame.title,text:frame.text,visual:frame.visual,
          layout:frame.layout,motif:frame.motif,...(shape==="video"?{duration:frame.duration}:{})};
      });
      if(previous&&frames.every((f,i)=>f.layout===composition(previous.frames[i],i,frames.length).layout))
        throw Error("La propuesta repite la distribución actual. Conservamos tus cambios.");
      const entry:AiRunEntry={id:meta.runId,at:meta.at,actor,action:"wireframe",provider:meta.provider,model:meta.model,status:"ok",
        inputTokens:meta.usage?.inputTokens,outputTokens:meta.usage?.outputTokens,durationMs:meta.durationMs,loggedOnServer:meta.loggedOnServer};
      setUndo({draft,entry:aiEntry});setAiEntry(entry);
      setDraft({channel,format,shape,aspect:formatAspect(format),frames,source:"ia",generatedAt:meta.at,by:actor,
        notes:result.notes||previous?.notes,provider:meta.provider,model:meta.model});
      applied=true;
      setNotice(previous?"Nueva distribución con tus textos e indicaciones. Podés deshacerla o guardar el boceto.":"Boceto listo para editar. Guardalo cuando estés conforme.");
    }catch(failure){
      if(controller.signal.aborted)return;
      const message=failure instanceof Error?failure.message:"No se pudo generar el boceto.";
      setError(message);
      if(!sharedOpen())onLog({id:"AI-"+crypto.randomUUID(),at:new Date().toISOString(),actor,action:"wireframe",provider:ai.status?.provider||"",model:ai.status?.model||"",status:"error",note:message.slice(0,200)});
    }finally{
      if(!controller.signal.aborted){setBusy(false);inflight.current=null;onDirty(applied||!!draft);}
    }
  }
  function reset(){setDraft(null);setAiEntry(undefined);setUndo(null);setNotice("");}
  function save(){
    if(!draft||busy||!editable||copyDirty)return;
    if(formats[draft.channel]!==draft.format||!channels.includes(draft.channel)){setError("Cambió el formato. Revisá el canal antes de guardar.");return;}
    if(onSave(draft,aiEntry))reset();
  }

  return <section className={o.card+" "+w.studio} aria-labelledby={"wireframe-"+record.id} aria-busy={busy}>
    <header className={w.heading}>
      <div><h3 id={"wireframe-"+record.id}>Boceto preliminar</h3>
        <p className={w.hint}>{editable?"Editá el título y el texto sobre cada cuadro. Diseño recibe la versión guardada.":"Distribución e indicaciones para Diseño."}</p>
      </div>
      {withFormat.length>1&&<select className={s.input} aria-label="Canal" value={channel} disabled={!!draft||busy||copyDirty} onChange={e=>changeChannel(e.target.value)}>
        {withFormat.map(c=><option key={c} value={c}>{c} · {formats[c]}</option>)}
      </select>}
    </header>
    {shown?<><div className={w.meta}>
      {withFormat.length<=1&&<strong>{shown.channel} · {shown.format}</strong>}
      {SHAPE_LABEL[shown.shape]} · {shown.aspect}
      <span className={shown.source==="ia"?w.ai:undefined}>{shown.source==="ia"?shown.provider==="anthropic"?"Claude":"IA":shown.source==="base"?"Estructura base":"Edición manual"}</span>
      {draft?<strong>Sin guardar</strong>:saved?"Guardado":"Vista previa"}
    </div>
    <ol className={w.frames} data-shape={shown.shape} aria-label="Cuadros del boceto">
      {shown.frames.map((frame,i)=>{
        const {layout}=composition(frame,i,shown.frames.length);
        return <li key={frame.id} className={w.tile} data-aspect={shown.aspect}>
          <div className={w.titleRow}>
            <span className={w.index} aria-label={labels[frame.kind]+" "+(i+1)}>{String(i+1).padStart(2,"0")}</span>
            {editable&&!needsAxes?<div className={w.picker}>
              <select aria-label={"Distribución del cuadro "+(i+1)} value={layout} disabled={busy} onChange={e=>patchFrame(i,{layout:e.target.value as Layout})}>
                {LAYOUTS.map(value=><option value={value} key={value}>{layoutNames[value]}</option>)}
              </select><ChevronDown size={14} aria-hidden/>
            </div>:<small>{layoutNames[layout]}</small>}
          </div>
          <SketchCanvas frame={frame} aspect={shown.aspect} index={i} total={shown.frames.length} disabled={busy}
            onEdit={editable&&!needsAxes?patch=>patchFrame(i,patch):undefined}/>
          <div className={w.note}>
            <strong><ScanEye size={14} aria-hidden/>Indicación visual</strong>
            {editable&&!needsAxes?<SketchText label="Indicación visual" value={frame.visual||""} placeholder="Encuadre, sujeto y composición" limit={300} disabled={busy}
              onChange={visual=>patchFrame(i,{visual})}/>:<p>{frame.visual}</p>}
          </div>
          {editable&&!needsAxes&&frame.kind==="escena"&&<label className={w.note}>Duración<input disabled={busy} value={frame.duration||""} maxLength={20} onChange={e=>patchFrame(i,{duration:e.target.value})}/></label>}
        </li>;
      })}
    </ol>
    {shown.notes&&<p className={w.hint}>{shown.notes}</p>}</>:<p className={o.muted}>Todavía no hay boceto para este canal.</p>}
    {error&&<p role="alert" className={s.fieldError}>{error}</p>}
    {notice&&<p role="status" className={w.status}>{notice}</p>}
    {editable&&needsAxes&&<p className={w.hint}>Para editar esta pieza de prueba, <a href={"/v2/clientes/"+record.client+"?view=plan#plan-contenidos"}>generá primero los ejes del ejemplo</a>.</p>}
    {editable&&!needsAxes&&<div className={w.foot}>
      {copyDirty&&<p className={w.hint}>Guardá los cambios del copy antes de generar o guardar el boceto.</p>}
      {trial&&left>0&&<label className={w.controls}><input type="checkbox" disabled={busy} checked={include} onChange={e=>setInclude(e.target.checked)}/>Usar lineamientos del plan de marketing</label>}
      <div className={w.bar}>
        <div className={w.tools}>
          {(ready||trial||!sharedOpen())&&<button type="button" className={draft?secondary:primary} onClick={generateAi}
            disabled={!ready||busy||!format||copyDirty} title={ready?undefined:trial?"Sin análisis disponibles":ai.status?.reason}>
            <Sparkles size={15} aria-hidden/>{busy?"Preparando boceto…":!ready&&!sharedOpen()?"Proponer con IA":regenerate?"Regenerar boceto con IA":"Generar boceto con IA"}
          </button>}
          {(!ready||!sharedOpen())&&<button type="button" className={secondary} onClick={generateBase} disabled={!format||busy}>
            <Layers3 size={15} aria-hidden/>{sharedOpen()?"Cambiar distribución manualmente":regenerate?"Regenerar estructura base":"Generar estructura base"}</button>}
          {undo&&<button type="button" className={ghost} disabled={busy} onClick={()=>{setDraft(undo.draft);setAiEntry(undo.entry);setUndo(null);setNotice("");}}>
            <Undo2 size={15} aria-hidden/>Deshacer propuesta</button>}
        </div>
        {draft&&<div className={w.tools}><button type="button" disabled={busy} className={ghost} onClick={reset}>Descartar cambios</button>
          <button type="button" className={primary} onClick={save} disabled={busy||copyDirty}>Guardar boceto</button></div>}
      </div>
      {trial&&<p className={w.hint}>{left>0?"Se usa 1 de "+left+" análisis disponibles. Claude recibe la idea, el copy de "+channel+" y los textos e indicaciones de este boceto.":"Sin análisis disponibles. Podés elegir la distribución de cada cuadro a mano."}</p>}
    </div>}
  </section>;
}
