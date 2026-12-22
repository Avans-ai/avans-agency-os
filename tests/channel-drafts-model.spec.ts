import { test, expect } from "@playwright/test";
import { draftRequest, draftPrompt, parseDraft } from "../lib/content-workspace/channel-drafts";
import { limitedProvider, model } from "../lib/client-profile/strategy";
import { channelCopy, formatShape, CONTENT_CHANNELS, CHANNEL_FORMATS } from "../app/v2/os/modules/content-channels";
import { wireframeFor } from "../app/v2/os/modules/content-wireframe";
import { proposalSeed, missingChannels } from "../app/v2/os/modules/prepare-publication";
import { editorialPlan } from "../app/v2/os/modules/editorial-plan";

const instagram = {channel:"Instagram",format:"Carrusel"} as const;
const tiktok = {channel:"TikTok",format:"Video"};
const request = draftRequest.parse({title:"Cuidados del telar",idea:"",axis:"",guidelines:true,revision:3,destinations:[instagram,tiktok]});
const slide = {title:"Cuidá tu telar",text:"Antes de empezar",visual:"Plano frontal con manos y madera",duration:""};
const ig = {...instagram,copy:"Guardá estos consejos.",frames:[slide,{...slide,title:"Revisá el peine"}]};
const tk = {...tiktok,copy:"¿Escuchás ese ruido?",frames:[{...slide,duration:"3 s"},{...slide,title:"Ajustá la tensión",duration:"5 s"}]};
const result = {brief:"Detalle del telar",check:"Confirmar material",concept:"Dos cuidados simples",variants:[tk,ig]};
const now="2026-12-22T14:00:00.000Z";
const approved = editorialPlan(undefined,"taller");
approved.values={tone:"Profesional y simple"};
approved.axes=[{id:"x",name:"Educación",description:"Enseñar a tejer",audience:"Grupo",formats:"Post"}];
approved.rules=[{id:"proh",type:"Nunca",rule:"Evitar prometer precio",basis:"",examples:"",status:"Validado"}];
const doc = {"content-guidelines:v2":{revision:1,values:{tone:"Anterior",forbiddenWords:"barato",password:"privado"},stages:{}},
  "module:contenidos:piezas":[{values:{copy:"privado"}}],"knowledge:v1":{rawText:"privado"}};

test("Borradores · una respuesta estructurada del proveedor para todos los canales, con plan vigente y sin datos ajenos",async()=>{
  const prompt = draftPrompt({...request,axis:"x"},doc,"taller",approved);
  const context = JSON.parse(prompt.user);
  expect(context.lineamientos).toMatchObject({tone:"Profesional y simple",forbiddenWords:"barato",never:["Evitar prometer precio"]});
  expect(context.eje).toBe("Educación");
  expect(prompt.user).not.toMatch(/privado|Anterior|password|knowledge/);
  expect(draftPrompt({...request,guidelines:false},doc,"taller",approved).user).not.toMatch(/Profesional|barato|Evitar prometer/);
  expect(()=>draftPrompt({...request,axis:"otra"},doc,"taller",approved)).toThrow("AXIS");
  let sent=0;
  const provider=limitedProvider({
    NODE_ENV:"production",AVANS_AUTH_REQUIRED:"true",VERCEL:"1",VERCEL_ENV:"production",VERCEL_GIT_REPO_OWNER:"Avans-ai",
    VERCEL_GIT_REPO_SLUG:"avans-agency-os",NEXT_PUBLIC_SUPABASE_URL:"https://pxppohtfbbkbodjqqfqb.supabase.co",
    AI_MODEL:model,AI_PROVIDER:"anthropic",ANTHROPIC_API_KEY:"prueba-sin-red"
  },async (_url,init)=>{
    sent++;
    const body=JSON.parse(String(init?.body));
    expect(body.messages[0].content).toBe(prompt.user);
    expect(body.tools[0].name).toBe("content_draft");
    return Response.json({content:[{type:"tool_use",name:"content_draft",input:result}]});
  });
  const {data}=await provider.generateStructured({...prompt,signal:AbortSignal.timeout(5000)});
  expect(sent).toBe(1);
  const fields = parseDraft(data,request,model,now);
  expect(fields).toMatchObject({brief:result.brief,controlPM:result.check});
  expect(fields.idea).toBe(result.concept);
  expect(fields.copy).toBe(ig.copy);
  expect(channelCopy(fields,"TikTok")).toBe(tk.copy);
  expect(wireframeFor(fields,"Instagram","Carrusel")?.frames[1]).toMatchObject({kind:"lamina",title:"Revisá el peine"});
  expect(wireframeFor(fields,"TikTok","Video")?.frames[0]).toMatchObject({kind:"escena",duration:"3 s"});
  expect(wireframeFor(fields,"Instagram","Reel")).toBeNull();
  for(const field of ["estado","aprobado","responsable","fecha","id","contentTransitions"])expect(fields).not.toHaveProperty(field);
});

test("Borradores · cubre todos los formatos, sin duplicados, canales extra ni publicaciones parciales",()=>{
  for(const channel of CONTENT_CHANNELS) for(const format of CHANNEL_FORMATS[channel]){
    const single={...request,destinations:[{channel,format}]};
    const shape=formatShape(format);
    const frames=shape==="single"?[slide]:shape==="video"?tk.frames:ig.frames;
    const record=parseDraft({...result,variants:[{copy:"Un mensaje",channel,format,frames}]},single,model,now);
    expect(wireframeFor(record,channel,format)?.shape).toBe(shape);
  }
  for (const variants of [[ig],[ig,ig],[ig,tk,tk],[ig,{...tk,copy:ig.copy}],[ig,{...tk,frames:[slide]}],[ig,{...tk,format:"Post"}],[tk,{...ig,copy:" "}],[{...ig,estado:"Aprobado"},tk]]) {
    expect(()=>parseDraft({...result,variants},request,model,now)).toThrow();
  }
  expect(draftRequest.safeParse({...request,destinations:[instagram,instagram]}).success).toBe(false);
  expect(draftRequest.safeParse({...request,destinations:[{channel:"Instagram",format:"Pin"}]}).success).toBe(false);
  expect(draftRequest.safeParse({...request,documents:[]}).success).toBe(false);
});

test("Ideas · el borrador inicial no se vuelve a pedir y se conserva el copy que editó la persona",()=>{
  const one={...request,destinations:[instagram]};
  const initial={...parseDraft({...result,variants:[ig]},one,model,now),canal:"Instagram",formato:"Carrusel"};
  const edited=proposalSeed({canal:"Instagram",formato:"Carrusel",copy:"Texto de Content"},initial);
  expect(missingChannels(edited)).toEqual([]);
  expect(channelCopy(edited,"Instagram")).toBe("Texto de Content");
  const expanded=proposalSeed({...edited,canales:'["Instagram","TikTok"]',formatos:'{"Instagram":"Carrusel","TikTok":"Video"}'},initial);
  expect(missingChannels(expanded)).toEqual(["TikTok"]);
  expect(channelCopy(expanded,"TikTok")).toBe("");
  expect(wireframeFor(expanded,"Instagram","Carrusel")?.frames).toHaveLength(2);
});
