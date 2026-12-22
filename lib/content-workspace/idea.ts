import type { IdeaProject } from "./attention";
import type { ModuleRecord } from "../../app/v2/os/modules/types";
import { documentLimit, records, type SharedDoc } from "./model";

export const ideaKey = "module:contenidos:ideas";
export const audioLimit = 44 + 16000 * 2 * 60;
export const ideaId = /^IDE-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const voicePath = (org:string,client:string,id:string) => {
  if(!ideaId.test(id)) throw Error("ID");
  return org+"/"+client+"/ideas/"+id+".wav";
};

// Solo PCM mono de 16 kHz generado por el grabador. No se aceptan archivos arbitrarios.
export function validVoice(raw:Buffer){
  return raw.length >= 3244 && raw.length <= audioLimit && !(raw.length%2) &&
    raw.toString("latin1",0,4)==="RIFF" && raw.readUInt32LE(4)===raw.length-8 &&
    raw.toString("latin1",8,16)==="WAVEfmt " && raw.readUInt32LE(16)===16 &&
    raw.readUInt16LE(20)===1 && raw.readUInt16LE(22)===1 && raw.readUInt32LE(24)===16000 &&
    raw.readUInt32LE(28)===32000 && raw.readUInt16LE(32)===2 && raw.readUInt16LE(34)===16 &&
    raw.toString("latin1",36,40)==="data" && raw.readUInt32LE(40)===raw.length-44;
}

export function captureRecord(doc:SharedDoc, slug:string, id:string, actor:string, text:string, audio:boolean, at:string, project?:IdeaProject){
  const rows=records(doc,ideaKey);
  if(!ideaId.test(id) || rows.some(row=>row.id===id) || rows.length>=3000) throw Error("ID");
  text=text.trim();
  if((!text && !audio) || text.length>3000)throw Error("TEXT");
  const record:ModuleRecord={
    id, client:slug, module:"contenidos", collection:"ideas", source:"manual",user:actor,
    createdAt:at,updatedAt:at,history:[{at,user:actor,text: audio?"Grabó una idea":"Anotó una idea"}],
    values:{idea:text.slice(0,150)||"Nota de voz",detalle:text.length>150?text:"",estado:"Nueva",origen:"Equipo",tipo:"Oportunidad",...(project?{projectId:project.id,proyecto:project.name}:{}),...(audio?{audio:"wav"}:{})},
  };
  const document={...doc,[ideaKey]:[record,...rows]};
  if(Buffer.byteLength(JSON.stringify(document))>documentLimit) throw Error("SIZE");
  return {record,document};
}
