// La nota se convierte en el dispositivo. El depósito de la cuenta admite WAV.
export function pcm16(samples:Float32Array) {
  const length=Math.min(samples.length,16000*60);
  const buffer=new ArrayBuffer(44+length*2), view=new DataView(buffer);
  const text=(at:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i));};
  text(0,"RIFF");view.setUint32(4,36+length*2,true);text(8,"WAVEfmt ");
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,16000,true);view.setUint32(28,32000,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);
  text(36,"data");view.setUint32(40,2*length,true);
  for(let i=0;i<length;i++){
    const f=Math.max(-1,Math.min(1,samples[i]));
    view.setInt16(44+i*2,Math.round(f*(f<0?32768:32767)),true);
  }
  return buffer;
}

export async function voiceFile(input:Blob){
  if(!input.size||input.size>10000000)throw Error("SIZE");
  const context=new OfflineAudioContext(1,1,16000);
  const decoded=await context.decodeAudioData(await input.arrayBuffer());
  if(decoded.duration<0.15 || decoded.duration>65)throw Error("DURATION");
  return new Blob([pcm16(decoded.getChannelData(0))],{type:"audio/wav"});
}

interface LocalSpeech {
  processLocally:boolean; lang:string; continuous:boolean; interimResults:boolean;
  onresult:(event:{resultIndex:number;results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void;
  onerror:()=>void; onend:()=>void; onstart:()=>void;
  start:(track:MediaStreamTrack)=>void; stop:()=>void; abort:()=>void;
}
type SpeechConstructor={
  new():LocalSpeech;
  available?:(options:{langs:string[];processLocally:true})=>Promise<string>;
};

// La captura no depende del dictado. Solo se transcribe una nota ya guardada
// cuando el administrador lo pide. Nunca se descarga un modelo ni se usa voz remota.
export async function transcribeNote(url:string,cancel:AbortSignal):Promise<string>{
  const w=window as unknown as {SpeechRecognition?:SpeechConstructor;webkitSpeechRecognition?:SpeechConstructor};
  const Speech=w.SpeechRecognition||w.webkitSpeechRecognition;
  // Chromium sin servicios de escritorio expone la API pero cierra la pestaña
  // incluso al consultar available(). El audio y el ingreso manual siguen disponibles.
  if(!Speech?.available||!window.AudioContext||!window.isSecureContext||/HeadlessChrome\//.test(navigator.userAgent))throw Error("UNAVAILABLE");
  const rec=new Speech();
  if(!("processLocally" in rec))throw Error("UNAVAILABLE");
  rec.processLocally=true;
  if(!rec.processLocally)throw Error("UNAVAILABLE");
  rec.continuous=true;rec.interimResults=false;
  const ctx=new AudioContext();
  const dest=ctx.createMediaStreamDestination();
  const track=dest.stream.getAudioTracks()[0];
  try{
    const timeout=AbortSignal.timeout(80000);
    const signal=AbortSignal.any([cancel,timeout]);
    await ctx.resume();
    let selected="";
    for(const lang of ["es-AR","es-ES"]){
      const pack=await Speech.available({langs:[lang],processLocally:true}).catch(()=>"unavailable");
      signal.throwIfAborted();
      if(pack==="available"){selected=lang;break;}
    }
    if(!selected||!rec.processLocally)throw Error("UNAVAILABLE");
    rec.lang=selected;
    const res=await fetch(url,{signal,mode:"same-origin",redirect:"error",cache:"no-store"});
    if(!res.ok||!res.headers.get("content-type")?.startsWith("audio/wav"))throw Error("AUDIO");
    const source=ctx.createBufferSource();
    source.buffer=await ctx.decodeAudioData(await res.arrayBuffer());
    source.connect(dest);
    signal.throwIfAborted();
    const parts:string[]=[];
    let finished=false;
    await new Promise<void>((resolve,reject)=>{
      const fail=()=>reject(Error("SPEECH"));
      signal.addEventListener("abort",fail,{once:true});
      rec.onresult=e=>{
        for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)parts.push(e.results[i][0].transcript);
      };
      rec.onerror=fail;
      rec.onstart=()=>{if(!signal.aborted)source.start();};
      source.onended=()=>{
        finished=true;
        try{rec.stop();}catch{fail();}
      };
      rec.onend=()=>{signal.removeEventListener("abort",fail);if(finished)resolve();else fail();};
      rec.start(track);
    });
    const text=parts.join(" ").trim();
    if(!text)throw Error("EMPTY");
    return text.slice(0,3000);
  }finally{
    try{rec.abort();}catch{ /* se cerró antes del inicio */ }
    track?.stop();
    void ctx.close();
  }
}
