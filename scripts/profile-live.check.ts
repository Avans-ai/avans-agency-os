import {test} from "@playwright/test";
import {strategyExample,checkExampleAnalysis} from "../lib/client-profile/strategy-example";
import {limitedProvider,compose} from "../lib/client-profile/strategy";
import {changeProfile} from "../lib/client-profile/model";
import {startStrategy} from "../app/v2/os/knowledge/strategy";

test("Solo QA de Taller Nube · respuestas, Discovery, competidor documentado y plan",async()=>{
 const env=process.env;
 if(env.VERCEL_ENV!=="preview"||env.VERCEL_GIT_COMMIT_REF!=="avans-ai"||env.VERCEL_GIT_COMMIT_MESSAGE?.trim()!=="QA temporal · Taller Nube · estrategia 21-12"||Date.now()>Date.parse("2026-12-21T18:57:00Z"))throw Error("QA_ONLY");
 const t=await strategyExample();
 const result=await compose(limitedProvider(),t.sources,"Taller Nube");
 if(!result.usage.inputTokens||!result.usage.outputTokens)throw Error("USAGE");
 const data=checkExampleAnalysis(result.data,t.sources);
 const draft=startStrategy(t.knowledge,data,t.sources,t.ctx,"Taller Nube");
 const state={...draft,updatedBy:t.ctx.actor,revision:1};
 changeProfile({},{"knowledge:v1":state},state.clientSlug,t.ctx.actor);
 if(state.questionnaire.responses["companyProfile.tagline"]?.origin!=="source")throw Error("ANSWERS");
 console.log("FICHA · prueba real de estrategia correcta",result.usage);
});
