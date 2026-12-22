import { seedKnowledge } from "../../app/v2/os/knowledge/state";
import { newItem } from "../../app/v2/os/knowledge/benchmark";
import type { KnowledgeState, KnowledgeItem } from "../../app/v2/os/knowledge/types";
import { contentStageTasks } from "../../app/v2/os/workflow-tasks";
import { channelValues } from "../../app/v2/os/modules/content-channels";
import { withWireframe, type Wireframe } from "../../app/v2/os/modules/content-wireframe";
import type { ModuleRecord } from "../../app/v2/os/modules/types";
import type { OsClient, OsTask } from "../../app/v2/os/os-data";
import { contentState } from "../../app/v2/os/modules/content-workflow";
import { editorialContext } from "../client-profile/editorial";
import { changeProfile } from "../client-profile/model";
import { changeDocument, piecesKey, records, type SharedDoc } from "./model";
import { isDeepStrictEqual as equal } from "node:util";

import {exampleSlug,practiceSlug,examplePiece,isExampleSlug} from "../../app/v2/os/modules/content-example";
export {exampleSlug,practiceSlug,examplePiece,isExampleSlug};
export const exampleName="ACA · Prueba de ejes";

const client:OsClient={
  slug:exampleSlug,name:exampleName,initials:"AC",services:["contenidos"],since:"",owner:"",team:[],contacts:[],nextSteps:[],
  context:{text:"",updated:"",objective:"",channels:"",nextMeeting:""},nextMilestone:{label:"",date:""},bubble:"",status:"al-dia",feeMonthly:0,contractUntil:"",
};
const ctx={actor:"Ejemplo de Avans",at:"2026-12-22T14:00:00.000Z"};
export type ExampleState={version:number;revision:number;knowledge:KnowledgeState;document:SharedDoc};

// Datos fijos del ejercicio. Ninguna lectura de fichas, piezas ni asignaciones reales.
export function exampleState(slug:string=exampleSlug,saved?:ExampleState):ExampleState{
  if(!isExampleSlug(slug))throw Error("SCOPE");
  const account=slug===practiceSlug?{...client,slug,name:"ACA · Taller de bocetos"}:client;
  const knowledge=seedKnowledge(account,undefined,[],[],true);
  const responses={
    "companyProfile.definition":"Ejemplo ficticio de una comunidad de automovilistas que comparte consejos prácticos para viajar en auto.",
    "targetSegments.records":"Familias que salen a la ruta y equipos que hacen viajes de trabajo en auto.",
  };
  for(const [questionId,value] of Object.entries(responses))
    knowledge.questionnaire.responses[questionId]={questionId,value,status:"answered",permission:"public",sourceReference:"Ejemplo ficticio",clarification:"",updatedAt:ctx.at,updatedBy:ctx.actor};
  const decision=(section:string,values:KnowledgeItem["values"]):KnowledgeItem=>({
    ...newItem(section,ctx),id:"ejemplo-"+section,status:"Validado",values,observedAt:ctx.at.slice(0,10),evidence:"Ejemplo ficticio para probar la revisión interna",
  });
  knowledge.plan.modules.estrategia=[
    decision("objectives",{statement:"Ayudar a preparar viajes en auto antes de salir a la ruta.",outcome:"Que la gente guarde una guía para revisar el auto, prever descansos y organizar la documentación.",indicator:"Guardados y consultas sobre preparación de viajes."}),
    decision("channels",{channel:"Instagram y LinkedIn",action:"Carruseles para familias y publicaciones con consejos para equipos.",content:"Preparación del viaje, pausas seguras y organización de documentos. Evitar promociones, precios y coberturas.",objective:"Que cada viaje se planifique con tiempo."}),
  ];
  const ig="Antes de salir a la ruta, estos tres pasos son tu mejor aliado. Guardá esta guía y viajá tranquilo con tu familia. 🚗";
  const li="Cuando los equipos viajan por trabajo, la preparación marca la diferencia. Revisión previa del vehículo, planificación de descansos estratégicos y documentación a mano no solo aseguran eficiencia, sino que cuidan a tu equipo. Tres hábitos simples que transforman la seguridad de cada traslado profesional.";
  let values:Record<string,string>={
    ...channelValues(["Instagram","LinkedIn"],{Instagram:"Carrusel",LinkedIn:"Publicación"}),
    titulo:"Prueba IA · Antes de salir a la ruta",fecha:"2026-12-23",estado:"Borrador",eje:"",
    idea:"Prepará el auto, organizá las paradas y tené la documentación a mano antes de viajar.",
    copy:ig,copysPorCanal:JSON.stringify({Instagram:ig,LinkedIn:li}),
    copyOrigen:"Ejemplo de viaje en auto",borradorIA:ctx.at,
  };
  const sketches=[
    ["Antes de salir a la ruta","Tres preparativos que no pueden faltar para viajar en auto con tranquilidad.","Auto en primer plano."],
    ["Revisá el vehículo","Neumáticos, aceite, luces, frenos y limpiaparabrisas. Un chequeo con tiempo evita sorpresas en la ruta.","Detalle de las cubiertas."],
    ["Planificá las paradas","Antes de salir, ubicá en el mapa las estaciones de servicio y los lugares donde podés parar a descansar.","Mapa de la ruta con paradas."],
    ["Documentación a mano","Licencia, comprobantes del auto, seguros y emergencias. Tené todo accesible antes de partir.","Documentación ordenada."],
  ];
  for(const igVersion of [false,true]){
    const frames=igVersion?sketches:[["Preparativos para viajes de trabajo en auto","Revisá el vehículo, planificá paradas y llevá los documentos.","Auto, ruta y documentos en tres columnas."]];
    const wire:Wireframe={channel:igVersion?"Instagram":"LinkedIn",format:igVersion?"Carrusel":"Publicación",shape:igVersion?"carousel":"single",aspect:"4:5",source:"manual",generatedAt:ctx.at,by:ctx.actor,
      frames:frames.map(([title,text,visual],i)=>({title,text,visual,id:"f"+(i+1),kind:igVersion?"lamina":"imagen"}))};
    values=withWireframe(values,wire);
  }
  if(slug===practiceSlug&&saved){
    // Copiar sólo el material editorial. La revisión, el historial y los avisos son del original.
    const original=records(saved.document,piecesKey).find(p=>p.id===examplePiece&&p.client===exampleSlug);
    if(original)for(const key of ["titulo","idea","canal","canales","formato","formatos","copy","copysPorCanal","wireframe","wireframesPorCanal"]){
      if(typeof original.values[key]==="string")values[key]=original.values[key];
    }
  }
  if(slug===practiceSlug)values.titulo="Copia editable · "+values.titulo.replace(/^Prueba IA · /,"");
  const piece:ModuleRecord={id:examplePiece,client:slug,module:"contenidos",collection:"piezas",source:"manual",user:ctx.actor,createdAt:ctx.at,updatedAt:ctx.at,values,history:[]};
  const task=contentStageTasks(account,piece,[],ctx.actor,ctx.at).current;
  piece.values.tareaId=task.id;
  return {version:0,revision:0,knowledge,document:{[piecesKey]:[piece],workflow:{seq:150,tasks:[task],ideas:[],services:{[slug]:["contenidos"]}}}};
}

export const exampleTasks=(s:ExampleState)=>(s.document.workflow as {tasks:OsTask[]}).tasks;

// El ensayo permite un solo eje vigente y termina al recibirlo el PM.
export function editExample(state:ExampleState,input:{scope:string;revision:number;changes:Record<string,unknown>},actor:string):ExampleState{
  const {knowledge:k,document}=state;
  const slug=k.clientSlug;
  if(!isExampleSlug(slug))throw Error("SCOPE");
  if(contentState(records(document,piecesKey)[0])!=="Borrador")throw Error("CLOSED");
  if(input.scope==="profile"){
    if(slug===practiceSlug||!k.plan.modules.contenidos?.some(row=>row.axisRefs))throw Error("SCOPE");
    if(input.revision!==k.revision||Object.keys(input.changes).some(key=>key!=="knowledge:v1"))throw Error("SCOPE");
    const next=changeProfile({"knowledge:v1":k},input.changes,slug,actor)["knowledge:v1"]!;
    const rows=next.plan.modules.contenidos??[];
    const stable=(x:KnowledgeState)=>({...x,revision:0,updatedAt:"",updatedBy:"",plan:{modules:{...x.plan.modules,contenidos:[]}},versions:[],dependencies:[],reviews:[],audit:[]});
    if(!equal(stable(k),stable(next))||rows.length>4||rows.some(i=>i.section!=="contentAxes"||!i.axisRefs)
      ||rows.filter(i=>i.status==="Validado").length>1)throw Error("SCOPE");
    return {...state,version:state.version+1,knowledge:next};
  }
  if(input.scope!=="content"||input.revision!==state.revision||
    Object.keys(input.changes).some(key=>key!==piecesKey&&key!=="workflow"))throw Error("SCOPE");
  const context=editorialContext(k,slug);
  const next=changeDocument(document,input,slug,"admin",actor,context).document;
  const pieces=records(next,piecesKey);
  const piece=pieces[0];
  if(pieces.length!==1||piece.id!==examplePiece||!["Borrador","Revisión interna de producción"].includes(contentState(piece))||
    (piece.values.eje&&!context?.plan.axes.some(a=>a.id===piece.values.eje)))throw Error("SCOPE");
  if(contentState(piece)!=="Borrador"&&(slug===practiceSlug||!piece.values.eje))throw Error("SCOPE");
  const result={...state,version:state.version+1,revision:state.revision+1,document:next};
  const tasks=exampleTasks(result);
  const open=tasks.filter(t=>t.status!=="Hecho"&&!t.archivedAt);
  if(tasks.length>2||open.length!==1||open[0].workItem?.id!==piece.id||open[0].workflow?.stage!==contentState(piece))throw Error("TASK");
  return result;
}
