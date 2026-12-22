// Composiciones cerradas. Nunca se interpreta HTML, CSS ni URLs del proveedor.
export const LAYOUTS = ["hero", "split", "mosaic", "headline", "badge", "sequence", "poster"] as const;
export const MOTIFS = ["photo", "map", "checklist", "person", "detail", "video", "car", "document"] as const;
export type Layout = typeof LAYOUTS[number];
export type Motif = typeof MOTIFS[number];
export type Composition = { layout?: Layout; motif?: Motif };
export const layoutNames: Record<Layout, string> = {
  hero:"Imagen principal", split:"Doble imagen", mosaic:"Mosaico", headline:"Titular arriba",
  badge:"Foco circular", sequence:"Secuencia", poster:"Afiche",
};
export const compositionProperties = {
  layout:{type:"string",enum:[...LAYOUTS]}, motif:{type:"string",enum:[...MOTIFS]},
};
export const layoutInstructions = [
  "Diseñá la composición de cada cuadro según su texto e indicación visual. Respetá las pautas de marca. Variá la jerarquía a lo largo de la secuencia.",
  "layout define la distribución. hero es una imagen superior y texto debajo, split son dos imágenes lado a lado, mosaic una principal y dos detalles, headline el título arriba de la imagen, badge un foco circular, sequence tres viñetas consecutivas y poster una imagen de fondo con el texto al pie.",
  "En motif elegí el motivo principal. photo para imagen general, map para recorridos, checklist para pasos, person para personas, detail para un objeto, video para acción, car para vehículos y document para papeles.",
].join(" ");

type Frame = Composition & {kind:string; title:string; text:string; visual:string};
// Las piezas anteriores siguen funcionando sin reescribirlas en la base.
export function composition(frame:Frame,index:number,total:number): Required<Composition> {
  const hints=(frame.visual||"").toLocaleLowerCase("es");
  const subject=hints+" "+(frame.title||"").toLocaleLowerCase("es");
  const motif = frame.motif && MOTIFS.includes(frame.motif) ? frame.motif :
    /mapa|itinerario|map |recorrido|ubicaci/.test(subject) ? "map" :
    /document|papeles|licencia/.test(subject) ? "document" :
    /checklist|lista|chequeo/.test(subject) ? "checklist" :
    /\bauto\b|vehículo|camioneta|automóvil/.test(subject) ? "car" :
    /retrato|persona|rostro|familia|equipo/.test(subject) ? "person" :
    /detalle|close.up|producto|objeto/.test(subject) ? "detail" :
    frame.kind==="escena" ? "video" : "photo";
  const layout = frame.layout && LAYOUTS.includes(frame.layout) ? frame.layout :
    /split|dividid|dos mitades|lado a lado/.test(hints) ? "split" :
    /tríptico|tres pasos|secuencia/.test(hints) ? "sequence" :
    /mosaico|collage|grilla/.test(hints) ? "mosaic" :
    /círculo|circular/.test(hints) ? "badge" :
    /pantalla completa|a sangre|superpuest/.test(hints) ? "poster" :
    index===0 ? "hero" : index===total-1 ? "badge" :
    (["mosaic","split","headline","sequence","poster"] as const)[index%5];
  return {layout,motif};
}
