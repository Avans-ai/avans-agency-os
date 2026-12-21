import type { Campaign } from "../app/v2/os/knowledge/strategy";
export function strategyFixture(source = "source-presentacion"): Campaign {
  const evidence = {
    source,
    quote: "Taller Nube fabrica lámparas de cerámica a mano.",
  };
  return {
    answers: [
      {
        ...evidence,
        questionId: "companyProfile.activity",
        value: "Fabricación de lámparas artesanales",
      },
    ],
    discovery: {
      ...evidence,
      business: "Taller Nube fabrica lámparas de cerámica.",
      offer: "Lámparas a medida",
      audience: "Estudios de arquitectura",
      obstacle: "Ver la luz en el espacio",
      opportunity: "Mostrar ambientes iluminados",
    },
    benchmark: [
      {
        source,
        quote:
          "El competidor ficticio Lumbre Sur muestra sus lámparas en ambientes terminados, con una foto diurna y otra nocturna.",
        brand: "Lumbre Sur",
        practice: "Combina fotografías de día y de noche.",
        learning: "Mostrar la pieza en una obra real desde el primer boceto.",
      },
    ],
    plan: {
      ...evidence,
      positioning: "Piezas de autor para proyectos de arquitectura",
      objective: "Conseguir consultas de estudios de arquitectura.",
      indicator: "Consultas por mes",
      channel: "Instagram",
      action: "Publicar una obra por semana",
      tone: "Claro y cercano",
    },
  };
}
