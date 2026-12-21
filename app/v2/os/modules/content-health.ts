import { isIsoDate } from "../metrics/period";
import {
  CONTENT_STATES,
  contentState,
  type ContentState,
} from "./content-workflow";
import type { ModuleRecord } from "./types";

const colors: Record<ContentState, string> = {
  Borrador: "#72798a",
  "Revisión interna de producción": "#5467c4",
  "Revisión preliminar del cliente": "#367da2",
  "Información del cliente": "#dc7817",
  Ajustes: "#c34562",
  Preproducción: "#a876cf",
  "Producción de diseño": "#7147b7",
  "Revisión interna del diseño": "#425589",
  "Aprobación final del cliente": "#bd5c29",
  Aprobado: "#348857",
  Programado: "#218c97",
  Publicada: "#106651",
};
export const stateColor = (state: ContentState) => colors[state];

export function healthByMonth(
  records: ModuleRecord[],
  slug: string,
  asOf: string,
) {
  const [year, month] = asOf.split("-").map(Number);
  const months = Array.from({ length: 4 }, (_, i) => ({
    id: new Date(Date.UTC(year, month - 1 + i, 1)).toISOString().slice(0, 7),
    total: 0,
    states: CONTENT_STATES.map((state) => ({ state, count: 0 })),
  }));
  let undated = 0;
  for (const record of records) {
    if (record.client !== slug) continue;
    const date = record.values.fecha;
    if (!date) {
      undated++;
      continue;
    }
    if (!isIsoDate(date)) continue;
    const row = months.find((m) => m.id === date.slice(0, 7));
    if (!row) continue;
    row.total++;
    row.states[CONTENT_STATES.indexOf(contentState(record))].count++;
  }
  return {
    months,
    undated,
    maximum: Math.max(1, ...months.map((m) => m.total)),
    visible: CONTENT_STATES.filter((_, index) =>
      months.some((m) => m.states[index].count > 0),
    ),
  };
}
