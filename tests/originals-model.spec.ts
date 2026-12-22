import {test,expect} from "@playwright/test";
import {exampleState,exampleSlug,practiceSlug,examplePiece,editExample} from "../lib/content-workspace/axis-example";
import {originalsRequest,originalTarget,originalItems,verifyOriginal} from "../lib/content-workspace/originals";
import {piecesKey,records,scopePattern} from "../lib/content-workspace/model";
import {canUploadOriginal} from "../app/v2/os/modules/content-workflow";

const selection={piece:examplePiece,channel:"Instagram",format:"Carrusel"};
const png={type:"image/png",size:32};
const data={action:"prepare",revision:0,...selection,start:0,files:[png,png]};
test("Originales · manifiesto privado por cliente, canal, cuenta y versión",()=>{
  const req=originalsRequest.parse(data);
  if(req.action!=="prepare")throw Error("prepare");
  const {document}=exampleState();
  const target=originalTarget(document,exampleSlug,req)!;
  const items=originalItems(req,"editor");
  const next=target.merge(items);
  expect(originalTarget(document,exampleSlug,req)?.items).toEqual([]);
  const current=originalTarget(next,exampleSlug,req)!;
  expect(current.items).toEqual(items);
  const original=current.path("org","aca",items[0]);
  expect(current.path("org2","aca",items[0])).not.toBe(original);
  expect(current.path("org","otra",items[0])).not.toBe(original);
  expect(current.path("org","aca",{...items[0],index:1})).not.toBe(original);
  expect(current.path("org","aca",{...items[0],revision:1})).not.toBe(original);
  const attached=originalsRequest.parse({...data,action:"attach",files:items.map(item=>({...png,id:item.id}))});
  if(attached.action!=="attach")throw Error("attach");
  expect(originalItems(attached,"editor")).toEqual(items);
  expect(current.path("org","aca",originalItems(attached,"otro")[0])).not.toBe(original);
  const replacement=originalItems({...req,start:1,files:[req.files[1]]},"editor");
  expect(originalTarget(current.merge(replacement),exampleSlug,req)?.items).toEqual([items[0],replacement[0]]);
  expect(originalTarget(next,practiceSlug,req)).toBeNull();
  expect(originalTarget(next,exampleSlug,{...req,channel:"LinkedIn",format:"Publicación",files:[req.files[0]]})?.items).toEqual([]);
  expect(scopePattern.test("content-originals:v1")).toBe(false);
});
test("Originales · rechaza destinos externos, campos adulterados, formatos incompatibles y firmas incorrectas",async()=>{
  const {document}=exampleState();
  for(const values of [{path:"otro"},{files:[{...png,url:"https://example.com/a"}]},{files:[{type:"image/svg+xml",size:8}]},{files:[]},{start:-1}]){
    expect(originalsRequest.safeParse({...data,...values}).success).toBe(false);
  }
  for(const values of [{start:9},{channel:"LinkedIn",format:"Publicación"},{channel:"Instagram",format:"Publicación"},{piece:"otro"},
    {files:[{type:"video/mp4",size:256}]},{files:[{...png,size:16*1024*1024}]}]){
    expect(originalTarget(document,exampleSlug,originalsRequest.parse({...data,...values}))).toBeNull();
  }
  const blob=new Blob([Buffer.from("89504e470d0a1a0a0000000d49484452","hex"),new Uint8Array(16)],{type:png.type});
  expect(await verifyOriginal(blob,png)).toBe(true);
  expect(await verifyOriginal(blob,{...png,size:31})).toBe(false);
  expect(await verifyOriginal(new Blob([new Uint8Array(32)],{type:png.type}),png)).toBe(false);
});
test("Originales · la carga respeta el rol y la etapa",()=>{
  const piece=records(exampleState().document,piecesKey)[0];
  expect(canUploadOriginal(piece,"content")).toBe(true);
  expect(canUploadOriginal(piece,"designer")).toBe(false);
  expect(canUploadOriginal(piece,"client")).toBe(false);
  const inDesign={...piece,values:{...piece.values,estado:"Producción de diseño"}};
  expect(canUploadOriginal(inDesign,"designer")).toBe(true);
  expect(canUploadOriginal(inDesign,"content")).toBe(false);
  expect(canUploadOriginal({...piece,values:{...piece.values,estado:"Revisión interna de producción"}},"pm")).toBe(false);
});
test("Ensayo de bocetos · copia el material de trabajo y separa guardado, archivos y validación",()=>{
  const sent=exampleState();
  const piece=records(sent.document,piecesKey)[0];
  sent.document[piecesKey]=[{...piece,values:{...piece.values,titulo:"El viaje",estado:"Revisión interna de producción",eje:"aprobado",contentTransitions:"[{}]"}}];
  sent.document["content-originals:v1"]={};
  const copy=exampleState(practiceSlug,sent);
  const duplicate=records(copy.document,piecesKey)[0];
  expect(duplicate.client).toBe(practiceSlug);
  expect(duplicate.values).toMatchObject({titulo:"Copia editable · El viaje",estado:"Borrador",eje:"",wireframesPorCanal:piece.values.wireframesPorCanal});
  expect(duplicate.values.contentTransitions).toBeUndefined();
  expect(copy.document["content-originals:v1"]).toBeUndefined();
  expect(()=>editExample(copy,{scope:"profile",revision:0,changes:{}},"test")).toThrow("SCOPE");
  expect(()=>editExample(sent,{scope:"content",revision:0,changes:{}},"test")).toThrow("CLOSED");
  expect(()=>exampleState("aca")).toThrow("SCOPE");
});
