import { formatAspect, formatShape } from "./content-channels";
import { cleanWireframe, withWireframe, type WireframeFrame } from "./content-wireframe";

export type ChannelProposal = {
  channel: string; format: string; copy: string; frames: Omit<WireframeFrame, "id" | "kind">[];
};

// Generar desde cero solo al crear la pieza. El editor posterior conserva las variantes manuales.
export function draftFields(variants: ChannelProposal[], model: string, at: string) {
  const copies = Object.fromEntries(variants.map(v=>[v.channel,v.copy]));
  let values: Record<string,string> = {
    copy: variants[0].copy, copysPorCanal: JSON.stringify(copies),
    copyOrigen: "Claude · borrador", borradorIA: at,
  };
  // El campo histórico de Diseño conserva el primer canal.
  for (const {channel,format,frames} of [...variants].reverse()) {
    const shape = formatShape(format);
    const kind = ({single:"imagen", carousel:"lamina", video:"escena", story:"pantalla"} as const)[shape];
    const wire = cleanWireframe({
      channel, format, shape, aspect: formatAspect(format), generatedAt: at, source: "ia", by: "Claude", provider: "anthropic", model,
      frames: frames.map((f,i)=>({ ...f, kind, id:"f"+(i+1), duration: shape==="video"?f.duration:undefined })),
    });
    values = withWireframe(values,wire);
  }
  return {copy:values.copy,copysPorCanal:values.copysPorCanal,wireframe:values.wireframe,wireframesPorCanal:values.wireframesPorCanal,copyOrigen:values.copyOrigen,borradorIA:values.borradorIA};
}
