import {test,expect} from "@playwright/test";
import {captureRecord,ideaKey,validVoice,voicePath} from "../lib/content-workspace/idea";
import {changeDocument} from "../lib/content-workspace/model";
import {pcm16} from "../app/v2/os/modules/idea-voice";
import {attentionFor,ideaDestinations} from "../lib/content-workspace/attention";
import {ideaContext,ideaPrompt,ideaProposal,verifiedIdea} from "../lib/content-workspace/idea-plan";
import type {OsTask} from "../app/v2/os/os-data";
import type {AuthContext} from "../lib/auth/authorize";

const id="IDE-e2221957-5bbc-446d-8247-111111111111";
const at="2026-12-20T12:00:00.000Z";
test("Nota de voz · WAV limitado a un minuto, path propio y original fuera del JSON",()=>{
  const raw=Buffer.from(pcm16(new Float32Array(16000*65).fill(.23)));
  expect(validVoice(raw)).toBe(true);
  expect(raw.length).toBe(44+60*32000);
  raw.writeUInt32LE(48000,24);
  expect(validVoice(raw)).toBe(false);
  expect(validVoice(Buffer.from("otra cosa"))).toBe(false);
  expect(()=>voicePath("org","a","../b")).toThrow();
  expect(voicePath("org","a",id)).not.toBe(voicePath("org","b",id));
  const {record,document}=captureRecord({},"a",id,"Test","",true,at);
  expect(record.values).toMatchObject({idea:"Nota de voz",audio:"wav"});
  expect(JSON.stringify(document).length).toBeLessThan(900);
  expect(()=>captureRecord(document,"a",id,"Test","otra",false,at)).toThrow();
  expect(()=>captureRecord(document,"a","IDE-e2221957-5bbc-446d-8247-222222222222","Test"," ",false,at)).toThrow();
});

test("Claude · limita las fuentes seleccionadas y descarta aprobaciones, canales y fechas inválidos",()=>{
  const {document}=captureRecord({},"a",id,"Test","Idea ficticia",false,at);
  const doc={...document,"content-guidelines:v2":{revision:1,values:{tone:"Formal",processNotes:"Privado"},stages:{}}};
  const input={id,updatedAt:at,revision:1,text:"Texto elegido",guidelines:true};
  expect(verifiedIdea(doc,"a",input).id).toBe(id);
  expect(()=>verifiedIdea(doc,"b",input)).toThrow();
  expect(()=>verifiedIdea(doc,"a",{...input,updatedAt:"otro"})).toThrow();
  expect(()=>verifiedIdea({...doc,[ideaKey]:[]},"a",input)).toThrow();
  const context=ideaContext(doc,"a",undefined,true);
  expect(context.rules.tone).toBe("Formal");
  const date="2026-12-20";
  const prompt=ideaPrompt(input.text,context,date);
  expect(prompt.user).toContain("Texto elegido");
  for(const hidden of ["Privado","Idea ficticia","actor@"])expect(prompt.user).not.toContain(hidden);
  expect(ideaContext(doc,"a",undefined,false).rules).toEqual({});
  const frames=[{title:"Del campo",text:"Algodón",visual:"Cosecha",duration:"3 s"},{title:"Al telar",text:"Hilo",visual:"Primer plano",duration:"4 s"}];
  const suggestion={frames,title:"Un proceso",concept:"Mostrar el paso a paso",axis:"otro",copy:"Primero...",channel:"Instagram",format:"Reel",date:"2026-12-25",brief:"Tres escenas",check:"Revisar fecha"};
  expect(JSON.parse(ideaProposal(suggestion,context,date).wireframe).frames[1]).toMatchObject({kind:"escena",title:"Al telar"});
  expect(ideaProposal(suggestion,context,date)).toMatchObject({fecha:"2026-12-25",eje:"",formato:"Reel"});
  expect(()=>ideaProposal({...suggestion,estado:"Aprobado"},context,date)).toThrow();
  expect(()=>ideaProposal({...suggestion,format:"Artículo"},context,date)).toThrow();
  expect(ideaProposal({...suggestion,date:"2021-12-25"},context,date).fecha).toBe("");
});

const ctx:AuthContext={email:"equipo@example.test",name:"María",userId:"1",memberships:[{organizationId:"o",role:"content_manager"}],assignments:[]};
const task={id:"p1",clientSlug:"a",owner:"Pendiente de asignación",title:"Pieza 1",status:"Por hacer",workItem:{id:"pza-1",collection:"piezas"},workflow:{kind:"content",stage:"Borrador",href:"https://otro.test"}} as OsTask;
const account={id:"c",slug:"a",name:"A",org:"o",contentActive:true,edit:true,role:"content",tasks:[task,task]};
test("Avisos · una por etapa, al rol responsable, sin duplicación ni enlaces externos",()=>{
  expect(attentionFor(ctx,[account])).toHaveLength(1);
  expect(attentionFor(ctx,[account])[0].href).toBe("/v2/clientes/a/contenido?seccion=calendario&pieza=pza-1");
  for(const change of [{edit:false},{contentActive:false},{org:"otra"},{slug:"otro"},{role:"designer"}])
    expect(attentionFor(ctx,[{...account,...change}])).toEqual([]);
  for(const change of [{owner:"Otra persona"},{status:"Hecho"},{archivedAt:at},{clientSlug:"b"}])
    expect(attentionFor(ctx,[{...account,tasks:[{...task,...change} as OsTask]}])).toEqual([]);
  expect(attentionFor(ctx,[{...account,tasks:[{...task,owner:"equipo@example.test"}]}])).toHaveLength(1);
  for(const [stage,role] of [["Revisión interna de producción","pm"],["Producción de diseño","designer"],["Aprobación final del cliente","pm"]]){
    const next={...account,role,tasks:[{...task,workflow:{...task.workflow!,stage}}]};
    expect(attentionFor(ctx,[next])).toHaveLength(1);
    expect(attentionFor(ctx,[{...next,role:"content"}])).toEqual([]);
  }
});

test("Captura global · destinos editables únicos sin tareas ni otras organizaciones",()=>{
  const duplicate={...account,id:"b",slug:"otra"};
  const clients=[account,duplicate,{...duplicate,id:"c2",org:"privada"},
    {...account,id:"d",slug:"fuera",org:"privada"},
    {...account,id:"e",slug:"inactiva",contentActive:false},
    {...account,id:"f",slug:"lectura",edit:false}];
  expect(ideaDestinations(ctx,clients)).toEqual([{id:account.id,name:account.name,slug:account.slug}]);
});

test("Ideas · la edición manual respeta el proyecto validado por el servidor",()=>{
  const project={id:"p1",name:"Lanzamiento"};
  const {record,document}=captureRecord({},"a",id,"Equipo","Idea inicial",false,at,project);
  const edit=(values:Record<string,string>)=>changeDocument(document,{
    revision:1,changes:{[ideaKey]:[{...record,values:{...record.values,...values}}]}
  },"a","admin","Equipo");
  expect(()=>edit({idea:"Texto revisado"})).not.toThrow();
  expect(()=>edit({projectId:"p2"})).toThrow("SCOPE");
  expect(()=>edit({proyecto:"Otro proyecto"})).toThrow("SCOPE");
});
