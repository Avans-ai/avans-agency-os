import { prepareExample, guideText } from "./example";
import { checkedCampaign } from "../../app/v2/os/knowledge/strategy";
import type { DraftSource } from "../../app/v2/os/knowledge/profile-draft";
export const brief =
  guideText +
  " Sus clientes son estudios de arquitectura que buscan piezas a medida. Cada modelo permite elegir el esmalte y se entrega en tres semanas. Los clientes piden ver cómo quedará la luz en su espacio. El competidor ficticio Lumbre Sur muestra sus lámparas en ambientes terminados, con una foto diurna y otra nocturna.";
export async function strategyExample() {
  const example = await prepareExample("2026-12-21T12:00:00Z", brief);
  return example;
}
export function checkExampleAnalysis(value: unknown, sources: DraftSource[]) {
  const x = checkedCampaign(value, sources, "Taller Nube");
  if (
    !x.discovery ||
    !x.plan ||
    !x.benchmark.some((b) => /Lumbre Sur/i.test(b.brand)) ||
    !x.answers.some(
      (a) =>
        a.questionId === "companyProfile.tagline" &&
        /luz que se amasa/i.test(a.value),
    ) ||
    !x.answers.some(
      (a) =>
        a.questionId === "companyProfile.coverage" && /La Plata/i.test(a.value),
    ) ||
    !x.answers.some(
      (a) => a.source === "source-presentacion" && /lámpara/i.test(a.value),
    )
  )
    throw Error("EXAMPLE");
  return x;
}
