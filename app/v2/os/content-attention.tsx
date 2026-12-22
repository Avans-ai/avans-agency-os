"use client";

import {useEffect,useRef,useState} from "react";
import {useOsStore} from "./os-store";
import type { Attention, IdeaDestination } from "../../../lib/content-workspace/attention";
import {Glyph} from "./glyphs";
import {buttonClass} from "./ui";
import s from "./os.module.css";

type Feed={items:Attention[];ideaClients:IdeaDestination[];projectsUnavailable?:boolean;unavailable:boolean;loading:boolean};
const empty:Feed={items:[],ideaClients:[],unavailable:false,loading:true};

export function useContentAttention(email?:string){
  const [feed,setFeed]=useState<Feed&{user?:string}>(empty);
  const {notify}=useOsStore();
  const toast=useRef(notify);
  useEffect(()=>{toast.current=notify;},[notify]);
  useEffect(()=>{
    if(!email)return;
    let previous:Set<string>|undefined;
    let current:AbortController|undefined;
    let timer:number;
    const refresh=async()=>{
      if(document.hidden)return;
      current?.abort();
      const ctrl=new AbortController();
      current=ctrl;
      try{
        const res=await fetch("/api/content-attention",{cache:"no-store",signal:ctrl.signal});
        if(!res.ok)throw Error("ACCESS");
        const {items,user,ideaClients,projectsUnavailable}:Pick<Feed,"items"|"ideaClients"|"projectsUnavailable">&{user:string}=await res.json();
        if(ctrl.signal.aborted)return;
        if(user!==email||!Array.isArray(items))throw Error("IDENTITY");
        if(previous){
          const added=items.filter(item=>!previous?.has(item.key));
          if(added.length)toast.current(added.length===1?added[0].name+" · "+added[0].title:added.length+" nuevas tareas de Contenidos","success");
        }
        previous=new Set(items.map(item=>item.key));
        setFeed({items,projectsUnavailable,ideaClients:Array.isArray(ideaClients)?ideaClients:[],loading:false,unavailable:false,user});
      }catch{
        if(!ctrl.signal.aborted)setFeed({...empty,loading:false,unavailable:true,user:email});
      }
    };
    const schedule=()=>{clearTimeout(timer);timer=window.setTimeout(refresh,350);};
    void refresh();
    const periodic=window.setInterval(refresh,45000);
    window.addEventListener("focus",schedule);
    window.addEventListener("avans-content-saved",schedule);
    document.addEventListener("visibilitychange",schedule);
    return ()=>{
      current?.abort();clearTimeout(timer);clearInterval(periodic);
      window.removeEventListener("focus",schedule);
      window.removeEventListener("avans-content-saved",schedule);
      document.removeEventListener("visibilitychange",schedule);
    };
  },[email]);
  return feed.user===email?feed:empty;
}

export function ContentAttention({feed}:{feed:Feed}){
  const [open,setOpen]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!open)return;
    const dismiss=(event:MouseEvent)=>{if(!ref.current?.contains(event.target as Node))setOpen(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape"){setOpen(false);trigger.current?.focus();}};
    document.addEventListener("mousedown",dismiss);
    document.addEventListener("keydown",escape);
    return ()=>{document.removeEventListener("mousedown",dismiss);document.removeEventListener("keydown",escape);};
  },[open]);
  const {items,loading,unavailable}=feed;
  return <div className={s.popWrap} ref={ref}>
    <button type="button" className={s.iconBtn} ref={trigger} aria-expanded={open} aria-haspopup="dialog"
      onClick={()=>{setOpen(!open);if(!open)window.dispatchEvent(new Event("avans-content-saved"));}}
      aria-label={"Notificaciones de Contenidos, "+(loading?"cargando":unavailable?"sin conexión":items.length+" pendientes")}>
      <Glyph name="bell" size={19} strokeWidth={2}/>
      {items.length>0&&<span aria-hidden className={s.bellCount}>{items.length>99?"99+":items.length}</span>}
    </button>
    {open&&<div className={s.popover+" "+s.attention} role="dialog" aria-label="Tareas de Contenidos">
      <div className={s.popHead}><span>Requieren tu atención</span>
        <button className={buttonClass("ghost",true)} onClick={()=>setOpen(false)}>Cerrar</button>
      </div>
      {!items.length?<p className={s.popNote}>{loading?"Consultando las cuentas…":unavailable?"No se pudieron actualizar las tareas. Volvé a abrir la campana para reintentar.":"Estás al día con Contenidos."}</p>:
      <ul className={s.popList}>{items.map(item=><li key={item.key}>
        <a href={item.href}><small>{item.name} · {item.stage}</small><strong>{item.title}</strong><small>{item.help}</small></a>
      </li>)}</ul>}
      <p className={s.popNote}>Cada aviso se retira al resolver o reasignar la tarea.</p>
    </div>}
  </div>;
}
