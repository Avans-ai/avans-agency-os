"use client";

import { useEffect,useRef,useState } from "react";
import { OSModal } from "../overlays";
import { buttonClass } from "../ui";
import { ensureSharedSaved,sharedOpen,sharedRevisions,sharedAttempts,updateSharedAttempts,sharedDraftAi } from "../shared-cache";
import { transcribeNote } from "./idea-voice";
import type { ModuleRecord } from "./types";
import q from "./ideas.module.css";
import s from "../os.module.css";

export function voiceLink(item:ModuleRecord){
  const audio=item.values.audio;
  if(!sharedOpen())return /^data:audio\/wav;base64,[a-z0-9+/=]+$/i.test(audio||"")?audio:"";
  return audio==="wav"?"/api/content-workspace/"+encodeURIComponent(item.client)+"/ideas?id="+encodeURIComponent(item.id):"";
}
export function ExpandIdea({item,onProposal,onClose}:{item:ModuleRecord;onProposal:(proposal:Record<string,string>)=>void;onClose:()=>void}){
  const v=item.values;
  const [text,setText]=useState(()=>[v.audio&&v.idea==="Nota de voz"?"":v.detalle?.startsWith(v.idea)?"":v.idea,v.detalle].filter(Boolean).join("\n").slice(0,3000));
  const [include,setInclude]=useState(true);
  const [transcribing,setTranscribing]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const ctrl=useRef<AbortController|null>(null);
  useEffect(()=>()=>ctrl.current?.abort(),[]);
  const voice=voiceLink(item);
  async function transcribe(){
    if(!voice||loading||transcribing||text.trim())return;
    const abort=new AbortController();
    ctrl.current=abort;
    setError("");setTranscribing(true);
    try{
      const transcript=await transcribeNote(voice,abort.signal);
      if(!abort.signal.aborted)setText(transcript);
    }catch{
      if(!abort.signal.aborted)setError("No se pudo transcribir en este equipo. Escuchá la nota y resumila en una frase. El audio sigue guardado.");
    }finally{if(!abort.signal.aborted)setTranscribing(false);}
  }
  async function generate(){
    if(loading||transcribing||!sharedDraftAi(item.client)||!sharedAttempts()||text.trim().length<3)return;
    setLoading(true);setError("");
    try{
      await ensureSharedSaved();
      ctrl.current=new AbortController();
      const result=await fetch("/api/content-workspace/"+encodeURIComponent(item.client)+"/ideas/expand",{
        method:"POST",headers:{"Content-Type":"application/json"},signal:ctrl.current.signal,
        body:JSON.stringify({id:item.id,updatedAt:item.updatedAt,text:text.trim(),guidelines:include,revision:sharedRevisions()?.revision})
      });
      const data=await result.json();
      if(!result.ok||!data.proposal?.titulo)throw Error(data.message||"No se pudo generar el borrador.");
      updateSharedAttempts(item.client,data.remaining);
      onProposal({...data.proposal,usarLineamientos:include?"si":"no"});
    }catch(e){setLoading(false);setError(e instanceof Error?e.message:"No se pudo generar la propuesta.");}
  }
  return <OSModal title="Ampliar con Claude" titleId="idea-expand" onClose={()=>{if(!loading)onClose();}} footer={<>
    <button className={buttonClass("ghost")} disabled={loading} onClick={onClose}>Cancelar</button>
    <button className={buttonClass("primary")} disabled={loading||transcribing||text.trim().length<3} onClick={generate}>{loading?"Preparando…":"Generar propuesta"}</button>
  </>}>
    <div className={q.prompt}>
      {voice&&<audio controls src={voice} aria-label="Escuchar nota" style={{width:"100%"}}/>}
      {voice&&!text.trim()&&<button type="button" className={buttonClass("secondary")} disabled={loading||transcribing} onClick={transcribe}>{transcribing?"Transcribiendo en el dispositivo…":"Transcribir en este dispositivo"}</button>}
      <label>Texto para Claude<textarea rows={5} maxLength={3000} className={s.input} value={text} disabled={loading||transcribing} onChange={e=>setText(e.target.value)} placeholder="Contá en una frase qué proponés en la nota de voz."/></label>
      <label className={q.check}><input type="checkbox" checked={include} disabled={loading} onChange={e=>setInclude(e.target.checked)}/>Incluir objetivos, público, tono, reglas de marca y ejes vigentes del cliente.</label>
      <small>Se envía el texto seleccionado. El audio se conserva en la cuenta. El copy y el boceto se preparan juntos en una prueba de ACA. Vas a poder revisar todo antes de guardar.</small>
      {error&&<p className={s.fieldError} role="alert">{error}</p>}
    </div>
  </OSModal>;
}
