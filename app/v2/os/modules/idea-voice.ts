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

interface LocalSpeech{
  processLocally:boolean;lang:string;continuous:boolean;interimResults:boolean;
  onresult:(event:{resultIndex:number;results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void;
  start:(track:MediaStreamTrack)=>void;stop:()=>void;
}

// Nunca volver al reconocimiento remoto si falta el paquete local.
type SpeechConstructor = {
  new(): LocalSpeech;
  available?:(options:{langs:string[];processLocally:true})=>Promise<string>;
};
export function localSpeech(track:MediaStreamTrack,onText:(text:string)=>void){
  const w=window as unknown as {SpeechRecognition?:SpeechConstructor;webkitSpeechRecognition?:SpeechConstructor};
  const Constructor=w.SpeechRecognition||w.webkitSpeechRecognition;
  if(!Constructor?.available)return;
  let closed=false;
  const speech=new Constructor();
  if(!("processLocally" in speech))return;
  speech.processLocally=true;
  speech.continuous=true;speech.interimResults=false;
  speech.onresult=e=>{
    for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)onText(e.results[i][0].transcript.trim());
  };
  const recognize=async()=>{
    for(const lang of ["es-AR","es-ES"]){
      const state=await Constructor.available!({langs:[lang],processLocally:true});
      if(closed||track.readyState!=="live")return;
      if(state==="available"&&speech.processLocally){
        speech.lang=lang;
        speech.start(track);
        return;
      }
    }
  };
  void recognize().catch(()=>{ /* Se guarda el audio aunque no haya dictado. */ });
  return ()=>{closed=true;try{speech.stop();}catch{/* sin reconocimiento activo */}};
}
