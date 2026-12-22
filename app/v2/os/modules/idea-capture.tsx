"use client";

import { useEffect,useRef,useState } from "react";
import { Lightbulb, Mic, Square, Trash2 } from "lucide-react";
import { OSModal } from "../overlays";
import { buttonClass } from "../ui";
import { useOsStore } from "../os-store";
import { osClients, type OsClient } from "../os-data";
import { canEditService } from "../director-data";
import type { IdeaDestination } from "../../../../lib/content-workspace/attention";
import { saveGlobalIdea, saveSharedIdea } from "../shared-cache";
import { useModuleRecords } from "./store";
import { ideas } from "./content-collections";
import { voiceFile } from "./idea-voice";
import q from "./ideas.module.css";
import s from "../os.module.css";

export function IdeaCapture({client}:{client:OsClient}){
  return <IdeaButton key={client.slug} contextual choices={[{id:client.slug,name:client.name,slug:client.slug}]}/>;
}

export function PlatformIdeaCapture({clients}:{clients:IdeaDestination[]}){
  const {identity,role,servicesOf,localHydrated}=useOsStore();
  if(identity)return <IdeaButton choices={clients}/>;
  if(!localHydrated)return null;
  const choices=osClients
    .filter(c=>servicesOf(c.slug).includes("contenidos")&&canEditService(role,c.slug,"contenidos"))
    .map(({slug,name})=>({id:slug,slug,name}));
  return <IdeaButton choices={choices}/>;
}

function IdeaButton({choices,contextual=false}:{choices:IdeaDestination[];contextual?:boolean}){
  // Conservar el destino y el audio aunque se actualice la campana mientras se graba.
  const [opened,setOpened]=useState<IdeaDestination[]|null>(null);
  if(!opened&&!choices.length)return null;
  const title="Anotar o grabar una idea"+(choices.length===1?" para "+choices[0].name:"");
  return <>
    <button type="button" className={q.fab} data-quick-idea="true" onClick={()=>setOpened(choices)}
      aria-label="Nueva idea" aria-haspopup="dialog" title={title}>
      <Lightbulb size={25} strokeWidth={2} aria-hidden/>
    </button>
    {opened&&<QuickNote choices={opened} contextual={contextual} close={()=>setOpened(null)}/>}
  </>;
}

function dataUrl(blob:Blob){
  return new Promise<string>((ok,fail)=>{
    const reader=new FileReader();
    reader.onload=()=>ok(String(reader.result));reader.onerror=fail;
    reader.readAsDataURL(blob);
  });
}

function QuickNote({choices,contextual,close}:{choices:IdeaDestination[];contextual:boolean;close:()=>void}){
  const {notify,identity}=useOsStore();
  const shared=!!identity;
  const [selected,setSelected]=useState(choices.length===1?choices[0].slug:"");
  const client=choices.find(c=>c.slug===selected);
  const {create}=useModuleRecords(selected,"contenidos",shared||!client?[]:["ideas"]);
  const [text,setText]=useState("");
  const [voice,setVoice]=useState<{wav:Blob;url:string}>();
  const [phase,setPhase]=useState<"ready"|"starting"|"recording"|"processing"|"saving">("ready");
  const [error,setError]=useState("");
  const [seconds,setSeconds]=useState(0);
  const stopped=useRef(true);
  const release=useRef<()=>void>(()=>{});
  const [id]=useState(()=>"IDE-"+crypto.randomUUID());
  const recording=phase==="recording";
  useEffect(()=>{
    stopped.current=false;
    return ()=>{stopped.current=true;release.current();};
  },[]);
  useEffect(()=>()=>{if(voice)URL.revokeObjectURL(voice.url);},[voice]);
  function cancel(){
    if(phase==="saving")return;
    if((recording||text.trim()||voice)&&!window.confirm("¿Descartar esta idea sin guardarla?"))return;
    close();
  }
  async function record(){
    setError("");setSeconds(0);setPhase("starting");
    let stream:MediaStream|undefined;
    try{
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder||!window.OfflineAudioContext)throw Error("MIC");
      stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1},video:false});
      const tracks=stream.getTracks();
      if(stopped.current){tracks.forEach(track=>track.stop());return;}
      const recorder=new MediaRecorder(stream);
      const parts: Blob[]=[];
      const start=Date.now();
      let ended=false;
      const timer=window.setInterval(()=>{
        const elapsed=Math.floor((Date.now()-start)/1000);
        setSeconds(Math.min(elapsed,60));
        if(elapsed>=60)release.current();
      },250);
      function stop(){
        if(ended)return;
        ended=true;
        window.clearInterval(timer);
        if(!stopped.current)setPhase("processing");
        if(recorder.state!=="inactive")recorder.stop();
        tracks.forEach(track=>track.stop());
      }
      release.current=stop;
      recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
      recorder.onerror=stop;
      recorder.onstop=async()=>{
        stop();
        if(stopped.current)return;
        try{
          const wav=await voiceFile(new Blob(parts,{type:recorder.mimeType}));
          if(!stopped.current)setVoice({wav,url:URL.createObjectURL(wav)});
        }catch{
          if(!stopped.current)setError("No se pudo leer la nota. Probá otra vez o escribí la idea.");
        }finally{if(!stopped.current)setPhase("ready");}
      };
      recorder.start();
      setPhase("recording");
    }catch{
      release.current();stream?.getTracks().forEach(track=>track.stop());
      if(!stopped.current){setError("No pude abrir el micrófono. Revisá el permiso del navegador o escribí la idea.");setPhase("ready");}
    }
  }
  async function submit(){
    const value=text.trim();
    if(!client||phase!=="ready"||(!value&&!voice))return;
    setPhase("saving");setError("");
    try{
      if(shared){
        const body=new FormData();
        body.set("id",id);body.set("text",value);
        if(voice)body.set("voice",voice.wav,"idea.wav");
        if(contextual)await saveSharedIdea(client.slug,body);
        else await saveGlobalIdea(client,body);
      }else{
        const audio=voice?await dataUrl(voice.wav):"";
        if(!create(ideas,{idea:value.slice(0,150)||"Nota de voz",detalle:value.length>150?value:"",tipo:"Oportunidad",origen:"Equipo",estado:"Nueva",...(audio?{audio}:{})}))throw Error("LOCAL");
      }
      window.dispatchEvent(new CustomEvent("avans-idea-saved",{detail:client.slug}));
      notify(shared?"Idea guardada en "+client.name:"Idea guardada en este navegador","success");
      close();
    }catch(e){
      setError(e instanceof Error&&e.message==="CONFLICT"?"La cuenta cambió. Conservá el texto o descargá el audio antes de actualizar.":"No pude confirmar el guardado. Conservá la nota y verificá la conexión.");
      setPhase("ready");
    }
  }
  return <OSModal title="Nueva idea" titleId="idea-capture" onClose={cancel} footer={<>
    <button className={buttonClass("ghost")} onClick={cancel} disabled={phase==="saving"}>Cancelar</button>
    <button className={buttonClass("primary")} disabled={!client||phase!=="ready"||(!voice&&!text.trim())} onClick={submit}>{phase==="saving"?"Guardando…":"Guardar idea"}</button>
  </>}>
    <div className={q.capture}>
      {choices.length===1&&<div className={q.account}><Lightbulb aria-hidden size={17}/> {choices[0].name} · Ideas</div>}
      <textarea aria-label="Idea" className={s.input} placeholder="¿Qué se te ocurrió?" rows={4} maxLength={3000} value={text}
        disabled={phase==="saving"} onChange={e=>setText(e.target.value)}/>
      {voice?<div className={q.player}>
        <audio controls src={voice.url} aria-label="Escuchar nota"/>
        <button aria-label="Quitar audio" className={buttonClass("ghost",true)} disabled={phase==="saving"} onClick={()=>setVoice(undefined)}><Trash2 size={18}/></button>
      </div>:<button className={q.mic} data-active={recording} disabled={!recording&&phase!=="ready"} onClick={recording?()=>release.current():record}>
        {recording?<><Square size={16} fill="currentColor"/>Detener · {seconds} s</>:<><Mic size={20}/>{phase==="starting"?"Abriendo micrófono…":phase==="processing"?"Preparando nota…":"Grabar audio"}</>}
      </button>}
      <small>{voice?"Podés guardar solo el audio. El texto es opcional.":"Hasta 1 minuto de audio. Podés planificar la idea después."}</small>
      {choices.length>1&&<label className={q.destination}>
        Cliente
        <select className={s.input} value={selected} disabled={phase==="saving"}
          onChange={event=>{setSelected(event.target.value);setError("");}}>
          <option value="" disabled>Elegí dónde guardar la idea</option>
          {choices.map(c=><option value={c.slug} key={c.id}>
            {choices.some(other=>other.id!==c.id&&other.name===c.name)?c.name+" · "+c.slug:c.name}
          </option>)}
        </select>
      </label>}
      {error&&<div role="alert" className={s.fieldError}>{error} {voice&&<a href={voice.url} download="idea.wav">Descargar audio</a>}</div>}
    </div>
  </OSModal>;
}
