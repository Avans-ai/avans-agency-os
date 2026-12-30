"use client";

import {useEffect, useRef, useState} from "react";
import {ChevronDown, ScanEye, Sparkles, Undo2, X} from "lucide-react";
import {sharedAttempts, sharedOpen, sharedSketchAi, axisExample} from "../shared-cache";
import {useUnsavedChanges} from "../navigation/back";
import {buttonClass} from "../ui";
import s from "../os.module.css";
import {formatAspect, formatShape} from "./content-channels";
import {baseWireframe, wireframeFor, type Wireframe, type WireframeFrame} from "./content-wireframe";
import {LAYOUTS, MOTIFS, composition, layoutNames, type Layout} from "./sketch-layout";
import {SketchText} from "./sketch-canvas";
import type {ModuleRecord} from "./types";
import type {AiRunEntry} from "./use-content-operations";
import type {ContentGuidelinesApi} from "./use-content-guidelines";
import type {useContentAi} from "./use-content-ai";
import w from "./sketch.module.css";

const kinds={single:"imagen",carousel:"lamina",story:"pantalla",video:"escena"} as const;
const labels={imagen:"Imagen",lamina:"Lámina",pantalla:"Pantalla",escena:"Escena"};
const primary=buttonClass("primary",true), secondary=buttonClass("secondary",true), ghost=buttonClass("ghost",true);

export type SketchOptions={
  editable:boolean; actor:string; guidelines:ContentGuidelinesApi; ai:ReturnType<typeof useContentAi>;
  onSave:(wireframe:Wireframe,entry?:AiRunEntry)=>unknown; onDirty:(dirty:boolean)=>void;
  onLog:(entry:AiRunEntry)=>unknown; copyDirty:boolean;
};

// La galería se identifica por cuenta, pieza, canal y formato. Todas las láminas
// comparten un único borrador hasta guardar o descartar la propuesta completa.
export function useSketchEditor(record:ModuleRecord,channel:string,format:string,copy:string,
  {editable,actor,guidelines,ai,onSave,onLog,onDirty,copyDirty}:SketchOptions){
  const [draft,setLocal]=useState<Wireframe|null>(null);
  const [undo,setUndo]=useState<{draft:Wireframe|null;entry?:AiRunEntry}|null>(null);
  const [aiEntry,setAiEntry]=useState<AiRunEntry>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [include,setInclude]=useState(true);
  const inflight=useRef<AbortController|null>(null);
  useEffect(()=>()=>{inflight.current?.abort()},[]);
  const wire=wireframeFor(record.values,channel,format);
  const saved=wire?.frames.length&&wire.shape===formatShape(format)?wire:null;
  const shown=draft||saved||baseWireframe({
    values:{...record.values,copy},channel,format,
    visual:{photoStyle:guidelines.values.photoStyle,designCriteria:guidelines.values.designCriteria},at:record.updatedAt,by:actor,
  });
  const trial=sharedSketchAi(record.client);
  const left=sharedAttempts();
  const ready=trial?left>0:!!ai.status?.configured&&!axisExample(record.client);
  const regenerate=!!(saved||draft);
  useUnsavedChanges("content-wireframe:"+record.id,!!draft||busy);

  function setDraft(value:Wireframe|null){
    setLocal(value);onDirty(!!value);setError("");
  }
  function patchFrame(index:number,patch:Partial<WireframeFrame>){
    if(busy||!editable||!shown.frames[index])return;
    setNotice("");setUndo(null);
    setDraft({...shown,by:actor,source:"manual",frames:shown.frames.map((frame,i)=>i===index?{...frame,...composition(frame,i,shown.frames.length),...patch}:frame)});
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
      setNotice(previous?"Nueva distribución. Conservamos tus textos e indicaciones.":"Boceto listo para revisar.");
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
    if(busy||!editable||copyDirty||(!draft&&saved))return false;
    if(!onSave(shown,aiEntry))return false;
    reset();
    return true;
  }
  function undoProposal(){
    if(!undo||busy)return;
    setDraft(undo.draft);setAiEntry(undo.entry);setUndo(null);setNotice("");
  }

  return {shown,saved,editable,patchFrame,busy,dirty:!!draft,reset,save,undo:undo?undoProposal:null,
    error,notice,generateAi,include,setInclude,trial,left,ready,reason:ai.status?.reason,copyDirty,regenerate};
}

type SketchEditor=ReturnType<typeof useSketchEditor>;

export function SketchControls({editor,index,onClose}:{
  editor:SketchEditor;index:number;onClose:()=>void;
}){
  const {shown,editable,saved,dirty,patchFrame,busy,error,notice,ready,trial,left,copyDirty,regenerate}=editor;
  const frame=shown.frames[index];
  if(!frame)return null;
  if(!editable)return frame.visual?<div className={w.note}>
    <strong><ScanEye size={14} aria-hidden/>Indicación visual</strong><p>{frame.visual}</p>
  </div>:null;
  const {layout}=composition(frame,index,shown.frames.length);
  return <div className={w.studio}>
    <div className={w.titleRow}>
      <strong>{labels[frame.kind]} {index+1} de {shown.frames.length}</strong>
      <div className={w.picker}>
        <select aria-label={"Distribución del cuadro "+(index+1)} value={layout} disabled={busy}
          onChange={e=>patchFrame(index,{layout:e.target.value as Layout})}>
          {LAYOUTS.map(value=><option value={value} key={value}>{layoutNames[value]}</option>)}
        </select><ChevronDown size={14} aria-hidden/>
      </div>
      {!dirty&&<button className={ghost} type="button" aria-label="Cerrar edición del boceto" onClick={onClose} disabled={busy}><X size={16} aria-hidden/></button>}
    </div>
    <div className={w.note}>
      <strong><ScanEye size={14} aria-hidden/>Indicación visual</strong>
      <SketchText label="Indicación visual" value={frame.visual||""} placeholder="Encuadre, sujeto y composición" limit={300} disabled={busy}
        onChange={visual=>patchFrame(index,{visual})}/>
    </div>
    {frame.kind==="escena"&&<label className={w.note}>Duración<input disabled={busy} value={frame.duration||""} maxLength={20}
      onChange={e=>patchFrame(index,{duration:e.target.value})}/></label>}
    {shown.notes&&<p className={w.hint}>{shown.notes}</p>}
    {copyDirty&&<p className={w.hint}>Guardá o descartá los cambios de la publicación antes de generar o guardar el boceto.</p>}
    {trial&&left>0&&<label className={w.controls}><input type="checkbox" disabled={busy} checked={editor.include}
      onChange={e=>editor.setInclude(e.target.checked)}/>Usar lineamientos del plan de marketing</label>}
    {(ready||trial||!sharedOpen())&&<button type="button" className={secondary} onClick={editor.generateAi}
      disabled={!ready||busy||copyDirty} title={ready?undefined:trial?"Sin análisis disponibles":editor.reason}>
      <Sparkles size={15} aria-hidden/>{busy?"Preparando boceto…":regenerate?"Regenerar boceto con IA":"Generar boceto con IA"}
    </button>}
    {trial&&<p className={w.hint}>{left>0?"Usa 1 de "+left+" análisis. Claude recibe la idea, el copy de "+shown.channel+" y los textos e indicaciones del boceto.":"Sin análisis disponibles. Podés editar a mano."}</p>}
    {!trial&&!ready&&!sharedOpen()&&editor.reason&&<p className={w.hint}>{editor.reason}</p>}
    {error&&<p role="alert" className={s.fieldError}>{error}</p>}
    {notice&&<p role="status" className={w.status}>{notice}</p>}
    {editor.undo&&<button type="button" className={ghost} disabled={busy} onClick={editor.undo}>
      <Undo2 size={15} aria-hidden/>Deshacer propuesta</button>}
    {(dirty||!saved)&&<div className={w.actions}>
      {dirty&&<button type="button" disabled={busy} className={ghost} onClick={()=>{editor.reset();onClose();}}>Descartar cambios</button>}
      <button type="button" className={primary} disabled={busy||copyDirty} onClick={()=>{if(editor.save())onClose();}}>Guardar boceto</button>
    </div>}
  </div>;
}
