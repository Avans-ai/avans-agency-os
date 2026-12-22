import {createHash} from "node:crypto";
import {z} from "zod";
import {CONTENT_CHANNELS,formatShape,isCompatible,pieceChannels,pieceFormats} from "../../app/v2/os/modules/content-channels";
import {wireframeFor} from "../../app/v2/os/modules/content-wireframe";
import {piecesKey,records,type SharedDoc} from "./model";

const media=z.enum(["image/png","image/jpeg","image/webp","video/mp4"]);
const position=z.number().int().min(0).max(19);
const selection=z.object({piece:z.string().min(1).max(100),channel:z.enum(CONTENT_CHANNELS),format:z.string().min(1).max(60)});
const upload=selection.extend({start:position,revision:z.number().int().nonnegative()});
const file=z.object({type:media,size:z.number().int().positive().max(20*1024*1024)});
export const originalsRequest=z.discriminatedUnion("action",[
  selection.extend({action:z.literal("list")}).strict(),
  upload.extend({action:z.literal("prepare"),files:z.array(file.strict()).min(1).max(20)}).strict(),
  upload.extend({action:z.literal("attach"),files:z.array(file.extend({id:z.uuid()}).strict()).min(1).max(20)}).strict(),
]);
export type OriginalRequest=z.infer<typeof originalsRequest>;
const entry=z.object({index:position,id:z.uuid(),revision:z.number().int().nonnegative(),author:z.string().regex(/^[0-9a-f]{64}$/),type:media}).strict();
export type Original=z.infer<typeof entry>;
const digest=(fields:string[])=>createHash("sha256").update(JSON.stringify(fields)).digest("hex");
// Fuera de las claves aceptadas por changeDocument. Solo este endpoint modifica el índice.
const key="content-originals:v1";
export function originalTarget(doc:SharedDoc,slug:string,req:OriginalRequest){
  const record=records(doc,piecesKey).find(x=>x.client===slug&&x.id===req.piece&&x.collection==="piezas");
  if(!record||!isCompatible(req.channel,req.format)||!pieceChannels(record.values).includes(req.channel)||
    pieceFormats(record.values)[req.channel]!==req.format)return null;
  const shape=formatShape(req.format);
  const count=shape==="carousel"?(req.channel==="LinkedIn"?20:10):shape==="single"?1:
    wireframeFor(record.values,req.channel,req.format)?.frames.length??20;
  if(req.action!=="list"&&(req.start+req.files.length>count||req.files.some(f=>f.type==="video/mp4"?
      !["story","video"].includes(shape):f.size>15*1024*1024)))return null;
  const group=digest([slug,record.id,req.channel,req.format]);
  const index=z.record(z.string().regex(/^[0-9a-f]{64}$/),z.array(entry).max(20)).parse(doc[key]??{});
  const items=index[group]??[];
  return {record,items,path:(org:string,account:string,item:Original)=>
    [org,account,"originals",group,item.author,item.revision,item.index,item.id].join("/")+"."+item.type.split("/")[1],
    merge:(files:Original[])=>{
      const combined=new Map(items.map(item=>[item.index,item]));
      for(const file of files)combined.set(file.index,file);
      return {...doc,[key]:{...index,[group]:[...combined.values()].sort((a,b)=>a.index-b.index)}};
    }};
}
export function originalItems(req:Exclude<OriginalRequest,{action:"list"}>,userId:string):Original[]{
  const author=digest([userId]);
  return req.files.map((item,i)=>({index:req.start+i,author,revision:req.revision,
    id:"id" in item?item.id:crypto.randomUUID(),type:item.type}));
}
export async function verifyOriginal(blob:Blob,expected:{size:number;type:string}){
  if(blob.size!==expected.size||blob.type.split(";")[0]!==expected.type)return false;
  const b=Buffer.from(await blob.slice(0,32).arrayBuffer());
  switch(expected.type){
    case "image/png":return b.subarray(0,8).toString("hex")==="89504e470d0a1a0a"&&b.toString("ascii",12,16)==="IHDR";
    case "image/jpeg":return b.subarray(0,3).toString("hex")==="ffd8ff";
    case "image/webp":return b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP";
    case "video/mp4":return b.toString("ascii",4,8)==="ftyp";
    default:return false;
  }
}
