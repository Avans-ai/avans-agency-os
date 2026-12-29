import {productionAlerts,productionLabel,allowed,type ProductionEntry} from "../../app/v2/os/modules/production";
import type { OsTask } from "../../app/v2/os/os-data";
import { pieceHref } from "../../app/v2/os/modules/content-calendar-state";
import type { AuthContext } from "../auth/authorize";

const help={
  "Borrador":["content","Verificá el copy y el boceto por canal. Editá lo necesario antes de enviar al PM."],
  "Revisión interna de producción":["pm","Revisá el borrador, resolvé observaciones y decidí si lo presentás al cliente."],
  "Revisión preliminar del cliente":["pm","Seguí la devolución del cliente sobre el borrador."],
  "Información del cliente":["pm","Revisá qué falta pedirle al cliente para destrabar la pieza."],
  "Preproducción":["content","Prepará las referencias y el pedido de diseño sobre el texto aprobado."],
  "Producción de diseño":["designer","Usá el boceto y el texto aprobados. Subí la pieza para revisión."],
  "Revisión interna del diseño":["content","Compará la pieza con el boceto y el texto aprobados antes de enviarla."],
  "Aprobación final del cliente":["pm","Seguí la aprobación final antes de coordinar la publicación."],
  "Aprobado":["content","Confirmá el canal, la fecha y la hora de publicación."],
} as const;

export type Attention={key:string;name:string;title:string;stage:string;help:string;href:string;at:string};
type Scope={acting?:string;production?:ProductionEntry[];slug:string;org:string;id:string;name:string;role:string;edit:boolean;contentActive:boolean;tasks:OsTask[]};
export type IdeaProject = { id: string; name: string };
export type IdeaDestination = Pick<Scope, "id" | "slug" | "name"> & { project?: IdeaProject };

// Una misma URL no puede apuntar a dos cuentas de distintas organizaciones.
export function ideaDestinations(ctx: AuthContext, accounts: Scope[]): IdeaDestination[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { slug } of accounts) {
    if (seen.has(slug)) duplicates.add(slug);
    seen.add(slug);
  }
  return accounts
    .filter(a => a.edit && a.contentActive && !duplicates.has(a.slug)
      && ctx.memberships.some(m => m.organizationId === a.org))
    .map(({ id, slug, name }) => ({ id, slug, name }));
}
const norm=(s:string)=>s.trim().toLowerCase().normalize("NFC");
export function attentionFor(ctx:AuthContext,accounts:Scope[]):Attention[]{
  const names=new Set([norm(ctx.email),norm(ctx.name||"")].filter(Boolean));
  const result=new Map<string,Attention>();
  for(const account of accounts){
    if(!account.edit||!account.contentActive||!ctx.memberships.some(m=>m.organizationId===account.org))continue;
    if(accounts.some(a=>a!==account&&a.slug===account.slug))continue;
    const managed=new Set<string>();
    for(const row of account.production||[]){
      if(!row?.id||!row.title)continue;
      const url="/v2/clientes/"+account.slug+"/contenido";
      const monthly="month" in row;
      if(!monthly)managed.add(row.id);
      for(const alert of productionAlerts(row)){
        if(!alert.roles.some(role=>allowed(account.acting??account.role,role)))continue;
        const key=[account.id,row.id,alert.code,row.state].join("|");
        const href=monthly?url+"?mes="+encodeURIComponent(row.month):pieceHref(url,row.id,row.date);
        result.set(key,{key,name:account.name,title:row.title,stage:monthly?row.state:productionLabel(row.state),href,help:alert.text,at:row.at});
      }
    }
    for(const t of account.tasks){
      if(t?.workItem&&managed.has(t.workItem.id))continue;
      if(!t||t.clientSlug!==account.slug||t.workflow?.kind!=="content"||t.status==="Hecho"||t.archivedAt||t.completedAt||t.workItem?.collection!=="piezas")continue;
      const id=t.workItem.id;
      if(typeof id!=="string"||!id||id.length>100||typeof t.title!=="string"||typeof t.owner!=="string")continue;
      const stage=t.workflow.stage;
      const target=stage==="Ajustes"
        ? (t.serviceId==="diseno-marca"?["designer","Aplicá los comentarios en una nueva versión del diseño."]:["content","Revisá las observaciones y corregí la propuesta."])
        : Object.hasOwn(help,stage)?help[stage as keyof typeof help]:null;
      if(!target)continue;
      const owner=norm(t.owner);
      const followUp=owner.startsWith("cliente ·")||!owner||owner==="pendiente de asignación";
      if(followUp ? account.role!==target[0]&&account.role!=="admin" : !names.has(owner))continue;
      const key=[account.id,t.id,stage,owner].join("|");
      result.set(key,{key,name:account.name,title:t.title.slice(0,200),stage,help:target[1],
        href:pieceHref("/v2/clientes/"+account.slug+"/contenido",id),
        at:typeof t.activity?.[0]?.when==="string"?t.activity[0].when:""});
    }
  }
  return [...result.values()].sort((a,b)=>b.at.localeCompare(a.at));
}
