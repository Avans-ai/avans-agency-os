"use client";
import {ArrowRight} from "lucide-react";
import Link from "next/link";
import { todayIso } from "../metrics/period";
import { useModuleRecords } from "./store";
import { healthByMonth, stateColor } from "./content-health";
import { monthLabel } from "./content-ui";
import sheet from "./planning.module.css";
import s from "../os.module.css";

export function ContentHealthPanel({ slug }: { slug: string }) {
  const { data } = useModuleRecords(slug, "contenidos", ["piezas"]);
  const { months, undated, maximum, visible } = healthByMonth(
    data.piezas ?? [],
    slug,
    todayIso(),
  );
  function href(id: string, state?: string) {
    const qs = new URLSearchParams({ vista: "lista", periodo: id });
    if (id !== "sin-fecha") qs.set("mes", id);
    if (state) qs.set("etapa", state);
    return "/v2/clientes/" + slug + "/contenido?" + qs;
  }
  return (
    <section
      className={s.surface + " " + sheet.health}
      aria-label="Salud de contenidos"
    >
      <div className={sheet.top}>
        <div>
          <span className={s.rotulo}>Contenidos</span>
          <h2>Estado de la planificación</h2>
        </div>
        <Link href={href(months[0].id)}>Ver planificación <ArrowRight size={15} aria-hidden/></Link>
      </div>
      {visible.length ? (
        <p>Elegí un tramo para ver las piezas de ese estado.</p>
      ) : (
        <p>Todavía no hay piezas con fecha para estos cuatro meses.</p>
      )}
      {months.map(({ id, total, states }) => (
        <div key={id} className={sheet.barRow}>
          <Link href={href(id)}>{monthLabel(id).replace(" de ", " ")}</Link>
          <div className={sheet.track}>
            {states
              .filter((x) => x.count)
              .map((x) => {
                const label =
                  monthLabel(id) + " · " + x.state + " · " + x.count;
                return (
                  <Link
                    key={x.state}
                    href={href(id, x.state)}
                    aria-label={label}
                    title={label}
                    style={{
                      background: stateColor(x.state),
                      flexBasis: (100 * x.count) / maximum + "%",
                    }}
                  >
                    <span>{x.count}</span>
                  </Link>
                );
              })}
          </div>
          <strong>{total}</strong>
        </div>
      ))}
      {visible.length > 0 && (
        <div className={sheet.legend}>
          {visible.map((state) => (
            <span key={state}>
              <i style={{ background: stateColor(state) }} />
              {state}
            </span>
          ))}
        </div>
      )}
      {undated > 0 && (
        <Link className={sheet.pending} href={href("sin-fecha")}>
          Sin fecha de publicación ({undated}) <ArrowRight size={15} aria-hidden/>
        </Link>
      )}
    </section>
  );
}
