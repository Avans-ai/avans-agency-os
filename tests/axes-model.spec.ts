import {test,expect} from "@playwright/test";
import {axisRequest,axisPrompt,axisDrafts} from "../lib/content-workspace/axis-proposals";
import {axisSources,axisRef,axisValidation,resolveAxisRefs} from "../app/v2/os/knowledge/axis-sources";
import {exampleSlug,exampleState,editExample,exampleTasks} from "../lib/content-workspace/axis-example";
import {changeProfile} from "../lib/client-profile/model";
import {savePlanItem} from "../app/v2/os/knowledge/mutations";
import {editorialPlan} from "../app/v2/os/modules/editorial-plan";
import {editorialContext} from "../lib/client-profile/editorial";
import {changeDocument,piecesKey,records} from "../lib/content-workspace/model";
import {attentionFor} from "../lib/content-workspace/attention";

const ctx={actor:"Ana Pérez",at:"2026-12-22T14:00:00.000Z"};
const one={name:"Preparar un viaje en auto",description:"Cómo revisar el auto antes de salir. Lista para guardar.",audience:"Familias que viajan",insight:"Permite anticipar necesidades.",piecesPerMonth:2,formats:"Carrusel y post",references:["F1","F3"]};
const second={...one,name:"Descansos en ruta",references:["F2","F4"]};
function ready(){
  const base=exampleState();
  const items=axisDrafts({axes:[one,second]},axisSources(base.knowledge,exampleSlug),[],ctx);
  const k=items.reduce((s,i)=>savePlanItem(s,i,"contenidos",["contenidos"],ctx),base.knowledge);
  return {...base,version:1,knowledge:{...k,revision:1,updatedBy:ctx.actor,updatedAt:ctx.at}};
}

test("Ejes · no envía datos sin seleccionar, confidenciales, borradores de estrategia ni datos de otra cuenta",()=>{
  const {knowledge:k}=exampleState();
  expect(axisSources(k,exampleSlug)).toHaveLength(4);
  expect(()=>axisSources(k,"otra")).toThrow();
  const sources=axisSources(k,exampleSlug);
  const refs=sources.map(axisRef);
  const prompt=axisPrompt([sources[0],sources[2]]);
  expect(prompt.user).toContain("Ficha");
  expect(prompt.user).toContain("Plan de marketing");
  expect(prompt.user).not.toContain("Familias que salen");
  expect(prompt.user).not.toContain("ejemplo-objectives");
  expect(prompt.user).not.toContain(ctx.actor);
  k.questionnaire.responses["companyProfile.definition"].permission="confidential";
  k.plan.modules.estrategia![0].status="Borrador";
  expect(axisSources(k,exampleSlug)).toHaveLength(2);
  expect(()=>resolveAxisRefs(axisSources(k,exampleSlug),refs)).toThrow();
  expect(axisRequest.safeParse({revision:1,sources:refs,rawText:"inyectado"}).success).toBe(false);
  expect(axisRequest.safeParse({revision:1,sources:[]}).success).toBe(false);
  expect(axisRequest.safeParse({revision:1,sources:[refs[0],refs[0]]}).success).toBe(false);
});

test("Ejes · Claude no puede validar, repetir temas ni inventar referencias",()=>{
  const {knowledge:k}=exampleState();
  const sources=axisSources(k,exampleSlug);
  for(const axis of [{...one,status:"Validado"},{...one,references:["F5"]},{...one,references:[]},{...one,piecesPerMonth:0}]){
    expect(()=>axisDrafts({axes:[axis]},sources,[],ctx)).toThrow();
  }
  const [item]=axisDrafts({axes:[one]},sources,[],ctx);
  expect(item.status).toBe("Borrador");
  expect(()=>axisDrafts({axes:[{...one,name:one.name.toUpperCase()}]},sources,[item],ctx)).toThrow();
  expect(axisValidation(k,item)).toHaveLength(0);
  k.plan.modules.estrategia![0].updatedAt="2026-12-24";
  expect(axisValidation(k,item)).not.toHaveLength(0);
  expect(()=>savePlanItem(k,{...item,status:"Validado"},"contenidos",["contenidos"],ctx)).toThrow();
});
test("Ejes · la API pide un borrador persistido antes de aprobar, conserva ediciones y permite un único eje en el ensayo",()=>{
  const state=ready();
  const k=state.knowledge;
  expect(editorialPlan(k,exampleSlug).axes).toHaveLength(0);
  const [a,b]=k.plan.modules.contenidos!;
  const next=savePlanItem(k,{...a,status:"Validado",values:{...a.values,name:"Preparación del viaje en auto"}},"contenidos",["contenidos"],ctx);
  const update={...next,revision:2};
  expect(()=>changeProfile({},{"knowledge:v1":{...update,revision:1}},exampleSlug,ctx.actor)).toThrow();
  const first=editExample(state,{scope:"profile",revision:1,changes:{"knowledge:v1":update}},ctx.actor);
  expect(editorialPlan(first.knowledge,exampleSlug).axes).toMatchObject([{name:"Preparación del viaje en auto"}]);
  const more=savePlanItem(update,{...b,status:"Validado"},"contenidos",["contenidos"],ctx);
  expect(()=>editExample(first,{scope:"profile",revision:2,changes:{"knowledge:v1":{...more,revision:3}}},ctx.actor)).toThrow();
  expect(()=>editExample(first,{scope:"profile",revision:1,changes:{"knowledge:v1":update}},ctx.actor)).toThrow();
  const before=records(state.document,piecesKey)[0];
  const invalid={...before,values:{...before.values,eje:b.id}};
  expect(()=>editExample(first,{scope:"content",revision:0,changes:{[piecesKey]:[invalid]}},ctx.actor)).toThrow();
  const editorial=editorialContext(first.knowledge,exampleSlug);
  const withAxis=(eje:string)=>changeDocument(first.document,{revision:0,changes:{[piecesKey]:[{...before,values:{...before.values,eje}}]}},exampleSlug,"content",ctx.actor,editorial);
  expect(()=>withAxis(b.id)).toThrow("AXIS");
  expect(()=>withAxis(a.id)).not.toThrow();
  expect(exampleTasks(first)).toHaveLength(1);
});
test("Ejes · la notificación de revisión llega al rol PM una vez y queda fuera de la bandeja de Content",()=>{
  const s=ready();
  const task=exampleTasks(s)[0];
  const review={...task,workflow:{...task.workflow!,stage:"Revisión interna de producción"}};
  const account={slug:exampleSlug,id:"trial",name:"Prueba",org:"avans",role:"pm",edit:true,contentActive:true,tasks:[{...task,status:"Hecho" as const},review,review]};
  const user={userId:"sample",email:"example@example.test",name:"PM",memberships:[{organizationId:"avans",role:"project_manager" as const}],assignments:[]};
  expect(attentionFor(user,[account])).toHaveLength(1);
  expect(attentionFor(user,[{...account,role:"content"}])).toHaveLength(0);
  expect(attentionFor(user,[{...account,org:"otro"}])).toHaveLength(0);
});

test("Ejes · se puede confirmar una nueva versión de una fuente sin sustituirla por otra",()=>{
  const k=ready().knowledge;
  const item=k.plan.modules.contenidos![0];
  const ref=item.axisRefs!.find(r=>r.id.startsWith("q:"))!;
  k.questionnaire.responses[ref.id.slice(2)].updatedAt="2026-12-23T15:00:00Z";
  expect(axisValidation(k,item)).toContain("Cambió una fuente. Revisá y actualizá el respaldo del eje antes de aprobarlo.");
  const sources=axisSources(k,exampleSlug);
  const refs=item.axisRefs!.map(r=>axisRef(sources.find(s=>s.id===r.id)!));
  const save=(axisRefs:typeof refs)=>{
    const approved=savePlanItem(k,{...item,status:"Validado",axisRefs},"contenidos",["contenidos"],ctx);
    return changeProfile({"knowledge:v1":k},{"knowledge:v1":{...approved,revision:2}},exampleSlug,ctx.actor);
  };
  expect(()=>save(refs)).not.toThrow();
  expect(()=>save([axisRef(sources[1]),refs[1]])).toThrow("AXIS");
});
