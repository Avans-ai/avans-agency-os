import { copy, answer, guideText } from "../lib/client-profile/example";
export const fixture = [
  {
    target: "companyProfile.activity",
    source: "source-presentacion",
    value: "Fabrica lámparas de cerámica a mano",
    quote: guideText,
    description: "",
  },
  {
    target: "companyProfile.tagline",
    source: "piece-pieza-nube",
    value: "Luz que se amasa",
    quote: copy,
    description: "",
  },
  {
    target: "companyProfile.coverage",
    source: "answers",
    value: "CABA y La Plata",
    quote: answer,
    description: "",
  },
];
