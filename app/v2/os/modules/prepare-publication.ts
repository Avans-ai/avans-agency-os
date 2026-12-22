import { ensureSharedSaved, sharedRevisions, sharedAccess, updateSharedAttempts } from "../shared-cache";
import { channelCopy, pieceChannels, pieceFormats, publicationDraft, publicationFields } from "./content-channels";
import { wireframeFor, withWireframe } from "./content-wireframe";

type Values = Record<string,string>;

// Al ampliar una idea ya se generó una variante. El texto que revisó la persona
// prevalece. Solo pedimos a Claude los canales o formatos que le falten.
export function proposalSeed(values: Values, initial: Values) {
  const channels = pieceChannels(values), formats = pieceFormats(values);
  const copies: Values = {};
  let fields: Values = {};
  for (const channel of channels) {
    const wire = wireframeFor(initial,channel,formats[channel]);
    copies[channel] = channel === initial.canal ? values.copy : "";
    if (wire && copies[channel]) {
      fields = withWireframe(fields,wire);
      fields.borradorIA = initial.borradorIA;
      fields.copyOrigen = values.copy===initial.copy?"Claude · borrador":"Editado por el equipo";
    }
  }
  if (channels.length===1 && !copies[channels[0]]) copies[channels[0]]=values.copy;
  return {...values,...fields,copy:copies[channels[0]],copysPorCanal:JSON.stringify(copies)};
}

export function missingChannels(values: Values) {
  const formats = pieceFormats(values);
  return pieceChannels(values).filter(c=>!wireframeFor(values,c,formats[c]) || !channelCopy(values,c).trim());
}

export async function preparePublication(slug:string, values:Values, guidelines:boolean, signal:AbortSignal) {
  const channels = missingChannels(values);
  if (!channels.length) return values;
  await ensureSharedSaved();
  const revisions=sharedRevisions();
  if (!revisions || !sharedAccess(slug) || signal.aborted) throw Error("La cuenta cambió. Volvé a abrir la pieza.");
  const draft = publicationDraft(values);
  const response=await fetch("/api/content-workspace/"+encodeURIComponent(slug)+"/draft",{
    method:"POST", headers:{"Content-Type":"application/json"}, signal,
    body:JSON.stringify({revision:revisions.revision, title:values.titulo, idea:values.idea, axis:values.eje,
      guidelines, destinations:channels.map(channel=>({channel,format:draft.formats[channel]}))}),
  });
  const result=await response.json().catch(()=>({}));
  updateSharedAttempts(slug,result.remaining);
  if (!response.ok) throw Error(result.message || "Claude no pudo preparar los borradores.");
  const now=sharedRevisions();
  if (!sharedAccess(slug)||!now||now.revision!==revisions.revision||now.profileRevision!==revisions.profileRevision)
    throw Error("Los datos cambiaron mientras Claude preparaba la propuesta. Revisá la cuenta.");
  const generated=result.draft as Values;
  if (!generated?.borradorIA || !generated.copysPorCanal) throw Error("La propuesta quedó incompleta.");
  const proposals=JSON.parse(generated.copysPorCanal);
  let fields:Values={...values,idea:values.idea||generated.idea,
    brief:values.brief||generated.brief,controlPM:values.controlPM||generated.controlPM,
    copyOrigen:values.copyOrigen||generated.copyOrigen,borradorIA:generated.borradorIA};
  for (const channel of [...channels].reverse()) {
    const wire=wireframeFor(generated,channel,draft.formats[channel]);
    const copy=proposals[channel];
    if (!wire?.frames.length||typeof copy!=="string"||!copy.trim()) throw Error("Falta el borrador de "+channel+".");
    fields=withWireframe(fields,wire);
    if (!draft.copies[channel]?.trim()) draft.copies[channel]=copy;
  }
  const {copy,copysPorCanal}=publicationFields(draft);
  return {...fields,copy,copysPorCanal};
}
