import { test,expect } from "@playwright/test";
import { exampleSlug, exampleState } from "../lib/content-workspace/axis-example";
import { sketchPrompt, sketchRequest, sketchResult } from "../lib/content-workspace/sketch";
import { piecesKey,records } from "../lib/content-workspace/model";
import { composition } from "../app/v2/os/modules/sketch-layout";
import { cleanWireframe,wireframeFor,withWireframe } from "../app/v2/os/modules/content-wireframe";
import { sketchSummary } from "../app/v2/os/modules/content-workflow";
import {draftPrompt,parseDraft} from "../lib/content-workspace/channel-drafts";

function sample(){
  const state=exampleState();
  const piece=records(state.document,piecesKey)[0];
  const wire=wireframeFor(piece.values,"Instagram","Carrusel")!;
  const frames=wire.frames.map((f,i)=>({title:f.title,text:f.text,visual:f.visual,duration:"",...composition(f,i,wire.frames.length)}));
  frames[0].title="Título corregido aun sin guardar";
  frames[1].visual="Plano lateral del vehículo. Mostrar las ruedas en primer plano.";
  const input=sketchRequest.parse({pieceId:piece.id,channel:wire.channel,format:wire.format,revision:0,updatedAt:piece.updatedAt,frames,guidelines:true});
  const output={frames:frames.map((f,i)=>({index:i+1,layout:f.layout==="hero"?"poster":"hero",motif:f.motif}))};
  return {doc:state.document,input,output,wire,piece};
}

test("Bocetos · la propuesta usa las correcciones actuales y únicamente el canal y la información autorizada",()=>{
  const {doc,input}=sample();
  doc["content-guidelines:v2"]={revision:1,stages:{},values:{designCriteria:"Composición vertical",secreto:"material confidencial"}};
  const prompt=sketchPrompt(input,doc,exampleSlug);
  expect(prompt.user).toContain(input.frames[0].title);
  expect(prompt.user).toContain(input.frames[1].visual);
  expect(prompt.user).toContain("Composición vertical");
  expect(prompt.user).not.toMatch(/trabajo|LinkedIn|confidencial|email|updatedAt/);
  expect(sketchPrompt({...input,guidelines:false},doc,exampleSlug).user).not.toContain("Composición vertical");
  expect(prompt.schema.properties.frames.items.properties).not.toHaveProperty("text");
  for(const change of [{channel:"YouTube" as const},{format:"Post"},{updatedAt:"viejo"},{pieceId:"otra"},{frames:[]}]){
    expect(()=>sketchPrompt({...input,...change},doc,exampleSlug)).toThrow();
  }
  expect(()=>sketchPrompt(input,doc,"otra-cuenta")).toThrow();
  expect(sketchRequest.safeParse({...input,clientId:"otro"}).success).toBe(false);
  expect(sketchRequest.safeParse({...input,frames:[{...input.frames[0],visual:"x".repeat(301)}]}).success).toBe(false);
  const [row]=records(doc,piecesKey);
  doc[piecesKey]=[{...row,values:{...row.values,estado:"Revisión interna de producción"}}];
  expect(()=>sketchPrompt(input,doc,exampleSlug)).toThrow("STAGE");
});

test("Bocetos · preserva la edición, rechaza cambios de orden o contenido y guarda las composiciones por canal",()=>{
  const {input,output,wire,piece}=sample();
  const changed=sketchResult(output,input);
  expect(changed[0].title).toBe(input.frames[0].title);
  expect(changed[1].visual).toBe(input.frames[1].visual);
  const updated=cleanWireframe({...wire,frames:wire.frames.map((f,i)=>({...f,...changed[i]}))});
  const values=withWireframe(piece.values,updated);
  expect(wireframeFor(values,"LinkedIn","Publicación")).toEqual(wireframeFor(piece.values,"LinkedIn","Publicación"));
  expect(wireframeFor(values,"Instagram","Carrusel")?.frames[0].layout).toBe("poster");
  expect(sketchSummary(values)).toContain("Afiche");
  for(const frames of [output.frames.slice(1),[...output.frames].reverse(),
      output.frames.map(f=>({...f,title:"sobrescrito"})),output.frames.map(f=>({...f,layout:"<script>"})),
      output.frames.map((f,i)=>({...f,layout:input.frames[i].layout}))]){
    expect(()=>sketchResult({frames},input)).toThrow();
  }
});
test("Bocetos · las propuestas iniciales del calendario y las regeneraciones usan el mismo lenguaje visual",()=>{
  const {input,piece}=sample();
  const frame={...input.frames[0],layout:"mosaic",motif:"car"};
  const dest={channel:"Instagram" as const,format:"Post"};
  const req={...dest,title:"Un viaje",idea:"Revisá el vehículo",axis:"",guidelines:true,revision:0,destinations:[dest]};
  const output={brief:"Una lista",check:"Revisar",concept:"Ruta",variants:[{...dest,copy:"Antes de salir",frames:[frame]}]};
  const fields=parseDraft(output,req,"Claude",piece.updatedAt);
  expect(wireframeFor(fields,"Instagram","Post")?.frames[0]).toMatchObject({title:frame.title,text:frame.text,visual:frame.visual,layout:frame.layout,motif:frame.motif});
  expect(draftPrompt(req,{},exampleSlug).schema.properties.variants.items.properties.frames.items.required).toContain("layout");
  const ask={...input,...dest,frames:[]};
  expect(sketchResult({frames:[frame]},ask)).toHaveLength(1);
  expect(()=>sketchResult({frames:[frame,frame]},ask)).toThrow();
  expect(()=>sketchResult({frames:[frame]},{...ask,format:"Reel"})).toThrow();
});
