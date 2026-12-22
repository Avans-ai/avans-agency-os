import {sharedOriginalWrite} from "../shared-cache";

export type OriginalMedia={url:string;video:boolean};
type Scope={piece:string;channel:string;format:string};
async function request(slug:string,scope:Scope,body:Record<string,unknown>){
  const response=await fetch("/api/content-workspace/"+encodeURIComponent(slug)+"/originals",{
    method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({...scope,...body}),
  });
  if(!response.ok)throw Error(response.status===409?"Cambió la pieza. Actualizá antes de subir el original.":
    response.status===403?"Revisá tu permiso y la etapa actual de la pieza.":
    response.status===422?"No se pudo verificar el archivo. Revisá su formato.":"No se pudo acceder a los originales. Volvé a intentar.");
  return response.json();
}

export async function listOriginals(slug:string,scope:Scope){
  const result:{items:(OriginalMedia&{index:number})[]}=await request(slug,scope,{action:"list"});
  return new Map<number,OriginalMedia>(result.items.map(item=>[item.index,{url:item.url,video:item.video}]));
}
export async function attachOriginals(slug:string,scope:Scope,start:number,selection:File[]){
  const files=selection.map(({type,size})=>({type,size}));
  await sharedOriginalWrite(slug,async revision=>{
    const {uploads}:{uploads:{id:string;url:string}[]}=await request(slug,scope,{action:"prepare",revision,start,files});
    if(uploads.length!==files.length)throw Error("No se pudo preparar la carga.");
    // El destino privado de cada archivo está firmado para una sola posición.
    for(const [i,{url}] of uploads.entries()){
      const body=new FormData();
      body.append("cacheControl","3600");
      body.append("",selection[i],"original");
      const sent=await fetch(url,{method:"PUT",body,redirect:"error",credentials:"omit",referrerPolicy:"no-referrer"});
      if(!sent.ok)throw Error("Falló la carga de la lámina "+(start+i+1)+". La selección anterior sigue vigente.");
    }
    const result=await request(slug,scope,{action:"attach",start,revision,
      files:files.map((f,i)=>({...f,id:uploads[i].id}))});
    return result.revision;
  });
}
