// utils/reportNarrative.util.ts

import genAI from "../../../../config/geminiConfig.js";
import type { IFleetReportSections } from "../../../../models/New_Model/transport_model/aiReport_model/aiFleetReport.model.js";
import { callGeminiTracked } from "../../monthlyUsage_controller/monthlyUsage.controller.js";
import type { IReportDataBundle } from "./reportData.util.js";

const GEMINI_MODEL = 'gemini-3.1-flash-lite';

/**
 * AI writes prose ONLY from the numbers it is given — it never invents a
 * figure. Scoring/aggregation above is deterministic; this just narrates it,
 * the same split used in runTripAnomalyAnalysis for classification questions.
 */
export async function draftReportNarrative(
    data: IReportDataBundle,
    schoolId:string

): Promise<{ sections: IFleetReportSections; aiGenerated: boolean }> {
    const prompt = `
You are writing a school transport fleet report for non-technical staff.
Use ONLY the facts below. Do not invent any number, bus, or driver not listed here.
If a list is empty, say so plainly instead of making something up.

HEADLINE:
${JSON.stringify(data.headline, null, 2)}

TOP WATCHLIST ENTRIES (highest risk first):
${JSON.stringify(data.watchlistTop, null, 2)}

FUEL EFFICIENCY TABLE:
${JSON.stringify(data.fuelTable, null, 2)}

ATTENDANCE-MISMATCH FACTS (may be empty):
${JSON.stringify(data.attendanceFacts, null, 2)}

SERVICE/FUEL VISIT FACTS (may be empty):
${JSON.stringify(data.serviceFuelFacts, null, 2)}

LEARNED RULES CREATED THIS PERIOD:
${JSON.stringify(data.learnedRules, null, 2)}

Reply with ONLY valid JSON (no markdown fences), in this exact shape:
{
  "headline": "1-2 sentences summarizing distance, trips, and the GPS-vs-entered km gap if any",
  "attention": "1-3 sentences on the highest-risk bus(es), or 'Nothing needs attention this period.' if the watchlist is empty",
  "fuelNarrative": "1 sentence with one worked numeric example from the fuel table, or 'No fill-to-fill data available this period.' if empty",
  "attendance": "1-2 sentences, or 'No attendance mismatches recorded this period.' if the facts list is empty",
  "serviceFuel": "1-2 sentences, or 'No service/fuel visit mismatches recorded this period.' if the facts list is empty",
  "learned": "1-2 sentences on rules learned, or 'No new rules were learned this period.' if empty",
  "recommendations": ["2 to 4 short, specific, actionable bullet points based only on the above"]
}`.trim();

    try {
        // const response = await genAI.models.generateContent({ model: GEMINI_MODEL, contents: prompt });
        const response = await callGeminiTracked(schoolId!, { model: GEMINI_MODEL, contents: prompt });
        const raw = (response.text ?? '').trim().replace(/^```json|```$/g, '').trim();
        const parsed = JSON.parse(raw);

        if (
            typeof parsed.headline !== 'string' ||
            typeof parsed.attention !== 'string' ||
            !Array.isArray(parsed.recommendations)
        ) {
            throw new Error('AI response missing required fields');
        }

        return { sections: parsed as IFleetReportSections, aiGenerated: true };
    } catch (err: any) {
        console.error('Gemini report drafting failed, using templated fallback:', err?.message || err);
        return { sections: templatedFallback(data), aiGenerated: false };
    }
}

function templatedFallback(data: IReportDataBundle): IFleetReportSections {
    const h = data.headline;

    const topWatchlist = data.watchlistTop[0];
    const topFuel = data.fuelTable[0];

    return {
        headline: `${h.totalGpsKm} GPS km across ${h.totalTrips} trips.${h.discrepancyPct != null ? ` Driver-entered km was ${h.discrepancyPct}% different from GPS.` : ''
            }`,
        attention: topWatchlist
            ? `${topWatchlist.registrationNo ?? topWatchlist.busId} has the highest risk score (${topWatchlist.risk}).`
            : 'Nothing needs attention this period.',
        fuelNarrative:
            topFuel && topFuel.kmplActual != null
                ? `${topFuel.registrationNo ?? topFuel.busId} ran at ${topFuel.kmplActual} km/L.`
                : 'No fill-to-fill data available this period.',
        attendance:
            data.attendanceFacts.length > 0 ? data.attendanceFacts.join(' ') : 'No attendance mismatches recorded this period.',
        serviceFuel:
            data.serviceFuelFacts.length > 0
                ? data.serviceFuelFacts.join(' ')
                : 'No service/fuel visit mismatches recorded this period.',
        learned:
            data.learnedRules.length > 0
                ? `${data.learnedRules.length} new rule(s) learned this period.`
                : 'No new rules were learned this period.',
        recommendations:
            data.sources.openQuestions > 0
                ? [`Answer the ${data.sources.openQuestions} open clarification question(s).`]
                : ['No outstanding actions this period.'],
    };
}