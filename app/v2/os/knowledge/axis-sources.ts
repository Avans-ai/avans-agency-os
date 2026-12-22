import { z } from "zod";
import { isValidated } from "../discovery/model";
import { planBlueprints } from "./blueprints";
import { questionnaireTemplate } from "./questionnaire";
import { discoveryOf } from "./state";
import type { KnowledgeItem, KnowledgeState } from "./types";

export type AxisSource = {
  id: string; group: "Ficha" | "Plan de marketing"; label: string;
  text: string; version: string;
};
export const sourceRefs = z.array(z.object({
  id:z.string().min(1).max(160),version:z.string().min(1).max(80),
}).strict()).min(1).max(12).refine(a=>new Set(a.map(x=>x.id)).size===a.length);
export type AxisRef = z.infer<typeof sourceRefs>[number];
export const axisFields=z.object({
  name:z.string().trim().min(3).max(100),
  description:z.string().trim().min(8).max(500),
  audience:z.string().trim().min(3).max(280),
  insight:z.string().trim().min(5).max(400),
  formats:z.string().trim().min(2).max(160),
  piecesPerMonth:z.number().int().min(1).max(31),
});
export type AxisFields=z.infer<typeof axisFields>;
export const axisKey=(x:string)=>x.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export const axisRef=({id,version}:AxisSource):AxisRef=>({id,version});

const allowedQuestions=new Set(["companyProfile.definition","companyProfile.activity","companyProfile.coverage",
  "companyProfile.tagline","offerings.records","businessUnits.records","targetSegments.records","b2bIcps.records","b2cIcps.records"]);
const selectedFields=["name","description","interests","needs","differentiators","benefits"];
function extract(v:unknown):string {
  if(typeof v==="string")return v.trim();
  if(!Array.isArray(v))return "";
  return v.slice(0,12).map(row=>typeof row==="string"?row:row&&typeof row==="object"?
    selectedFields.map(key=>typeof row[key]==="string"?row[key]:"").filter(Boolean).join(" · "):"").filter(Boolean).join("\n");
}

// El formulario muestra exactamente el texto que el servidor puede enviar.
// Quedan afuera archivos, notas internas, contactos, importes y respuestas confidenciales.
export function axisSources(k:KnowledgeState|undefined,slug:string):AxisSource[]{
  if(!k)return [];
  if(k.clientSlug!==slug)throw Error("SCOPE");
  const list:AxisSource[]=[];
  const add=(id:string,label:string,raw:string,version:string,plan=false)=>{
    const text=raw.trim().slice(0,800);
    if(text && id.length<=160 && version)list.push({id,group:plan?"Plan de marketing":"Ficha",label,text,version});
  };
  for(const q of questionnaireTemplate.sections.flatMap(s=>s.questions)){
    const r=k.questionnaire.responses[q.id];
    if(!allowedQuestions.has(q.id)||!r||r.demo||r.permission==="confidential"||
      !["answered","validated"].includes(r.status))continue;
    add("q:"+q.id,q.label,extract(r.value),r.updatedAt);
  }
  const d=discoveryOf(k);
  const c=d.companyProfile;
  if(isValidated(d,"companyProfile",c))
    add("d:"+c.id,"Descripción del negocio",[c.definition,c.activity,c.coverage,c.tagline].filter(Boolean).join(" · "),c.updatedAt);
  for(const kind of ["offerings","targetSegments","b2bIcps","b2cIcps"] as const)
    for(const row of d[kind]){
      if(isValidated(d,kind,row))add("d:"+row.id,kind==="offerings"?"Producto o servicio":"Público",extract([row]),row.updatedAt);
    }
  for(const service of ["estrategia","contenidos"] as const)
    for(const row of k.plan.modules[service]??[]){
      if(row.demo||row.status!=="Validado"||(service==="contenidos"&&row.section!=="contentRules"))continue;
      const bp=planBlueprints.find(b=>b.id===row.section&&b.service===service);
      if(!bp)continue;
      const text=bp.fields.filter(f=>f.kind!=="relations"&&typeof row.values[f.key]==="string"&&String(row.values[f.key]).trim())
        .map(f=>f.label+" · "+String(row.values[f.key]).trim()).join("\n");
      if(text)add("p:"+row.id,bp.label,text,row.updatedAt,true);
    }
  return list.filter(s=>list.filter(x=>x.id===s.id).length===1);
}
export function resolveAxisRefs(sources:AxisSource[],refs:AxisRef[]){
  return sourceRefs.parse(refs).map(ref=>{
    const src=sources.find(s=>s.id===ref.id&&s.version===ref.version);
    if(!src)throw Error("La fuente cambió. Volvé a elegir los datos que justifican el eje.");
    return src;
  });
}
export function axisValidation(k:KnowledgeState,item:KnowledgeItem){
  if(item.section!=="contentAxes"||!item.axisRefs)return [];
  const errors:string[]=[];
  if(!axisFields.safeParse(item.values).success||!item.owner?.trim()||!item.evidence?.trim()||!item.observedAt)
    errors.push("Completá el eje, su público, el fundamento, los formatos y la cantidad de piezas.");
  if((k.plan.modules.contenidos??[]).some(i=>i.id!==item.id&&i.section==="contentAxes"&&
    axisKey(String(i.values.name))===axisKey(String(item.values.name))))errors.push("Ya hay un eje con ese nombre.");
  try{resolveAxisRefs(axisSources(k,k.clientSlug),item.axisRefs);}
  catch{errors.push("Cambió una fuente. Revisá y actualizá el respaldo del eje antes de aprobarlo.");}
  return errors;
}
