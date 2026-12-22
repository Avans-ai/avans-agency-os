"use client";

import type { WireframeFrame } from "./content-wireframe";
import { composition, type Motif } from "./sketch-layout";
import w from "./sketch.module.css";

// La copia invisible participa del tamaño de la grilla incluso cuando se abre
// un <details> cerrado. No depende de mediciones iniciales ni de scrollHeight.
export function SketchText({label,value,placeholder,limit,disabled,onChange}:{
  label:string;value:string;placeholder:string;limit:number;disabled?:boolean;onChange:(value:string)=>void;
}){
  return <span className={w.grow}>
    <span aria-hidden>{(value||placeholder)+"\u200b"}</span>
    <textarea rows={1} aria-label={label} maxLength={limit} value={value} disabled={disabled}
      placeholder={placeholder} onChange={e=>onChange(e.target.value)}/>
  </span>;
}

function SymbolBlock({motif}:{motif:Motif}){
  const picture=<><circle cx="42" cy="30" r="9" fill="#fafbfb"/>
    <path d="M-30 102 29 45 55 67 77 47 133 102Z" fill="#b4bbc0"/>
    <path d="M17 102 77 47 145 102Z" fill="#a3acb2"/></>;
  return <svg viewBox="0 0 120 96" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
    {motif==="photo"?picture:
    motif==="map"?<>
      <path stroke="#eef1f2" strokeWidth="7" d="M-15 8 19 27 70 22 115 -9M-8 50 27 56 45 105M44 -5 78 70 131 77M90 109 84 51 118 35 147 42"/>
      <path d="M27 74 48 47 69 51 90 23" stroke="#808c94" strokeWidth="3" strokeDasharray="4 5"/>
      <circle cx="27" cy="74" r="7" fill="#fff" stroke="#747e85" strokeWidth="3"/>
      <path d="M90 40C83 32 77 26 77 18a13 13 0 1 1 26 0c0 8-6 14-13 22Z" fill="#737f87"/>
      <circle cx="90" cy="18" r="5" fill="#fff"/>
    </>:motif==="car"?<>
      <path d="M16 73h88" stroke="#a2abb1" strokeWidth="4"/>
      <path d="M24 47 36 26Q38 22 43 22H77Q82 22 84 26L96 47V67H24Z" fill="#8f9aa2"/>
      <path d="M32 43 41 28H79L88 43Z" fill="#f4f6f7"/>
      <path d="M29 62V70M91 62V70" stroke="#8f9aa2" strokeWidth="10"/>
      <path d="M32 53H42M78 53H88M52 61H68" stroke="#f5f6f7" strokeWidth="5"/>
    </>:motif==="document"||motif==="checklist"?<>
      <rect x="28" y="13" width="60" height="74" rx="5" fill="#aeb8be" transform="rotate(-10 58 50)"/>
      <rect x="33" y="9" width="58" height="73" rx="5" fill="#f8f9fa"/>
      <rect x="44" y="19" width="27" height="5" rx="2" fill="#858f97"/>
      {[34,48,62].map(y=><g key={y}>
        {motif==="checklist"?<path d={`M44 ${y+2}l3 3 6-7`} stroke="#828e97" strokeWidth="3"/>:null}
        <path d={`M${motif==="checklist"?59:44} ${y+2}H${y===62?70:80}`} stroke="#bac2c7" strokeWidth="5"/>
      </g>)}
    </>:motif==="person"?<>
      <circle cx="60" cy="32" r="20" fill="#a1acb3"/>
      <path d="M19 96C19 43 101 43 101 96" fill="#a1acb3"/>
    </>:motif==="video"?<>
      <circle cx="60" cy="48" r="28" fill="#a1abb2"/><path d="M53 34 74 48 53 62Z" fill="white"/>
    </>:<>
      <circle cx="60" cy="48" r="36" fill="#e8ecee"/>
      <path d="m60 18 29 16v30L60 80 31 64V34Z" fill="#adb7bd"/>
      <path d="m31 34 29-16 29 16-29 16Z" fill="#fcfcfc"/><path d="M60 50 89 34V64L60 80Z" fill="#8d98a0"/>
    </>}
  </svg>;
}

export function SketchCanvas({frame,index,total,aspect,onEdit,disabled,thumbnail=false}:{
  frame:WireframeFrame;index:number;total:number;aspect:"4:5"|"9:16";onEdit?:(patch:Partial<WireframeFrame>)=>void;disabled?:boolean;thumbnail?:boolean;
}){
  const {layout,motif}=composition(frame,index,total);
  const extra:Motif=motif==="photo"?"detail":"photo";
  const blocks=layout==="mosaic"?[motif,extra,"detail" as const]:
    layout==="split"?[motif,extra]:layout==="sequence"?[motif,extra,"checklist" as const]:[motif];
  return <div className={w.surface} data-layout={layout} data-aspect={aspect} data-small={thumbnail||undefined} aria-hidden={thumbnail||undefined}>
    <div className={w.sheet}>
      <div className={w.art} aria-hidden>{blocks.map((m,i)=>
        <div key={i}><SymbolBlock motif={m}/></div>)}</div>
      <div className={w.title}>
        {thumbnail?null:onEdit?<SketchText label="Título" value={frame.title} placeholder="Título" limit={120} disabled={disabled} onChange={title=>onEdit({title})}/>:frame.title}
      </div>
      {(onEdit||thumbnail||frame.text)&&<div className={w.body}>
        {thumbnail?null:onEdit?<SketchText label="Texto" value={frame.text} placeholder="Texto de apoyo" limit={400} disabled={disabled} onChange={text=>onEdit({text})}/>:frame.text}
      </div>}
      {frame.duration&&!thumbnail&&<span className={w.timer}>{frame.duration}</span>}
    </div>
  </div>;
}
