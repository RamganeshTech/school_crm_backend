// utils/transportAnomalyDetection.util.ts
import { Types } from 'mongoose';
import { DailyTripLogModel } from '../../../../models/New_Model/transport_model/dailyTrip.model.js';
import { DEFAULT_MISUSE_WEIGHTS, DEFAULT_THRESHOLDS, TransportDetectionConfigModel } from '../../../../models/New_Model/transport_model/transportDetectionThreshold.model.js';
import { LocationLogModel } from '../../../../models/New_Model/transport_model/locationLog.model.js';
import { DetectionRuleModel } from '../../../../models/New_Model/transport_model/classification_model/transportDetectionRule.model.js';
import { ClassificationModel, type ClassificationRole } from '../../../../models/New_Model/transport_model/classification_model/classification.model.js';
import genAI from '../../../../config/geminiConfig.js';
import type { IUserRole } from '../../../../models/New_Model/UserModel/userModel.model.js';
import type { RoleBasedRequest } from '../../../../utils/types.js';
import type { Response } from 'express';
import { createAuditLog } from '../../audit_controllers/audit.controllers.js';
import { GeofenceCandidateModel } from '../../../../models/New_Model/transport_model/geofenceCandidate.model.js';
import GeoFenceModel from '../../../../models/New_Model/transport_model/geoFence.model.js';
import { callGeminiTracked } from '../../monthlyUsage_controller/monthlyUsage.controller.js';

export const GEMINI_MODEL = 'gemini-3.1-flash-lite'

const NO_QUESTION_BELOW = 20; // not in TransportDetectionConfig yet — see note at the bottom

interface IDetectedSignal {
    category: string;
    label: string;
    weight: number;
    score: number;
    detail: string;
}

/**
 * Entry point. Call this from endTrip(), AFTER the trip is marked
 * "completed" and BEFORE res.json(...) is sent.
 *
 * This never throws — a bad Gemini call or a bad query must not stop
 * a driver's trip from closing. Any failure is logged and swallowed.
 */
export async function runTripAnomalyAnalysisClassfication(tripId: Types.ObjectId | string): Promise<void> {
    try {
        const trip = await DailyTripLogModel.findById(tripId);
        if (!trip) return;

        // const config = await TransportDetectionConfigModel.findOne({ schoolId: trip.schoolId });
        // const thresholds = config?.thresholds ?? DEFAULT_THRESHOLDS;
        const config = await TransportDetectionConfigModel.findOne({ schoolId: trip.schoolId });
        const thresholds = { ...DEFAULT_THRESHOLDS, ...((config?.thresholds as any)?.toObject() ?? {}) };
        // This gets the scoring weights.
        // In simple terms, weights determine how many points an unusual event contributes to the total anomaly score.
        const weights = config?.misuseWeights ?? DEFAULT_MISUSE_WEIGHTS;

        //  getting all the pings for that particular pings
        const pings = await LocationLogModel.find({ tripId: trip._id }).sort({ timestamp: 1 }).lean();

        //  Detect unusual activities
        //  thie signal will have the array of objects like this 

        // signal = [{
        //     category: 'trip_duration_exceeded',
        //     label: 'Trip open longer than the max allowed duration',
        //     weight: weights.rosterSignals,
        //     score: weights.rosterSignals,
        //     detail: `Trip ran ${hours.toFixed(1)} h`
        // }, {
        //     category: 'no_movement',
        //     label: 'Pings recorded but ~0 GPS distance',
        //     weight: weights.trackerVsPhoneMismatch,
        //     score: weights.trackerVsPhoneMismatch,
        //     detail: `${pings.length} pings logged but trackedKm is 0`
        // }, ...]
        const signals = detectSignals(trip, pings, thresholds, weights);

        // This adds the scores of every detected signal.
        const totalScore = signals.reduce((s, sig) => s + sig.score, 0);


        if (totalScore < NO_QUESTION_BELOW) return; // nothing worth a human's time

        // const category = [...signals].sort((a, b) => b.score - a.score)[0].category;
        // const category = [...signals].sort((a, b) => b.score - a.score)[0]?.category;
        const category = [...signals].sort((a, b) => b.score - a.score)[0]!.category;

        // what the above category holds does is 
        // Suppose the signals are:          Category Score
        // 
        // trip_duration_exceeded	            20
        // gps_gap	                            15
        // unexplained_halt	                    25
        // no_movement	                        30

        // The highest score is 30.
        //  so the cateogory holds no_movement
        // category = 'no_movement';

        // Because the system needs one primary category to check whether
        //  an existing detection rule can automatically handle this type of anomaly.
        // The other signals are still retained as evidence.


        // 1. does a learned rule already cover this pattern?
        const dayOfWeek = new Date(trip.tripStartedAt ?? trip.date).getDay();
        const rule = await DetectionRuleModel.findOne({
            schoolId: trip.schoolId,
            active: true,
            $and: [
                { $or: [{ 'match.busId': trip.busId }, { 'match.busId': { $exists: false } }] },
                { $or: [{ 'match.category': category }, { 'match.category': { $exists: false } }] },
                {
                    $or: [
                        { 'match.dayOfWeek': dayOfWeek },
                        { 'match.dayOfWeek': { $exists: false } },
                        { 'match.dayOfWeek': { $size: 0 } },
                    ],
                },
            ],
        });

        if (rule) {
            await DetectionRuleModel.incrementHit(rule._id);
            // "never silent" — matches the prototype's rule panel behaviour
            console.info(`Trip ${trip._id} auto-classified by rule "${rule.description}" → ${rule.outcome}`);
            // TODO: write to AuditLogModel here once we settle its signature for system-triggered events (see note below)
            return;
        }

        // 2. no rule matched — draft a question for a human
        // const routedRole: IUserRole = totalScore >= 70 ? 'correspondent' : 'administrator';
        const routedRole: IUserRole[] =
            totalScore >= 70
                ? ['correspondent', 'administrator', 'viceprincipal', 'principal']
                : ['administrator', 'viceprincipal'];

        const severity: 'high' | 'medium' | 'low' = totalScore >= 70 ? 'high' : 'medium';

        const drafted = await draftQuestionWithAI(trip, signals, totalScore, category);

        await ClassificationModel.create({
            schoolId: trip.schoolId,
            category,
            severity,
            routedRole,
            refModel: 'DailyTripLogModel',
            refId: trip._id,
            title: drafted.title,
            evidence: signals.map(s => ({ label: s.label, weight: s.weight, score: s.score, detail: s.detail })),
            options: drafted.options.map(text => ({ text })),
            misuseScore: totalScore,
            status: 'open',
            generatedBy: 'ai',
        });
    } catch (err: any) {
        console.error('runTripAnomalyAnalysis failed (trip still closes normally):', err?.message || err);
    }
}

/**
 * Pure, synchronous rule-based scoring. No AI here — AI only drafts the
 * human-facing text afterwards. Keeping detection deterministic means
 * the misuseScore is always reproducible/auditable, never AI-guessed.
 */
function detectSignals(
    trip: any,
    pings: any[],
    thresholds: typeof DEFAULT_THRESHOLDS,
    weights: typeof DEFAULT_MISUSE_WEIGHTS
): IDetectedSignal[] {
    const signals: IDetectedSignal[] = [];

    // trip duration exceeded
    if (trip.tripStartedAt && trip.tripEndedAt) {
        const hours = (trip.tripEndedAt.getTime() - trip.tripStartedAt.getTime()) / 36e5;
        // The bus trip took longer than the school's configured maximum duration.
        // Suppose:
        // - Maximum allowed trip duration = 2 hours.
        // - Actual trip duration = 3 hours.
        // 3 > 2 // true
        if (hours > thresholds.maxTripHours) {
            signals.push({
                category: 'trip_duration_exceeded',
                label: 'Trip open longer than the max allowed duration',
                weight: weights.rosterSignals,
                score: weights.rosterSignals,
                detail: `Trip ran ${hours.toFixed(1)} h, above the ${thresholds.maxTripHours} h limit.`,
            });
        }
    }

    // GPS gap detection
    for (let i = 1; i < pings.length; i++) {
        const gapMin = (new Date(pings[i].timestamp).getTime() - new Date(pings[i - 1].timestamp).getTime()) / 60000;
        // This checks whether the system stopped receiving GPS location records for more than five minutes.
        // eg: Between ping 3 and ping 4, there is a 10-minute gap. so the system will be creating the classification
        if (gapMin > 5) {
            signals.push({
                category: 'gps_gap',
                label: 'GPS gap',
                weight: weights.deviceSignals,
                score: Math.min(weights.deviceSignals, Math.round(gapMin)),
                detail: `No pings for ${gapMin.toFixed(0)} min, between ping #${i} and #${i + 1}.`,
            });
            break; // one flagged gap is enough evidence; don't spam the list
        }
    }

    // Unexplained halt detection 
    let haltStart: any = null;
    for (const p of pings) {
        if (p.speed <= 3) {
            haltStart = haltStart ?? p;
        } else if (haltStart) {
            const durMin = (new Date(p.timestamp).getTime() - new Date(haltStart.timestamp).getTime()) / 60000;
            // If the configured halt threshold is five minutes, the system detects a halt lasting five minutes.
            // Also, the current loop only evaluates a halt when movement resumes. If the trip ends while the bus is still stationary, that final halt is not evaluated.  

            // eg: 
            // Time	Speed
            // 10:00	30 km / h
            // 10:01	0 km / h
            // 10:02	0 km / h
            // 10:03	0 km / h
            // 10:04	0 km / h
            // 10:05	0 km / h
            // 10:06	25 km / h

            // thresholds.breakFlagMin = 5;

            //  so fromt he 10:01 to 10:05 for  minutes the bus is idle so totally the minutes it is stayed idle is 5 
            // and the threshold breakflagMin is 5, so so 5 >= 5 so the condition executes signal got pushed 

            //  technical reason:
            // The system remembers the first stationary GPS record (10:01).
            // The bus continues to remain stationary. becuse in the 10:02 it is 0km/h 
            // At 10:06, the speed becomes 25.
            // Again, 25 is only an example of the configured weight.

            if (durMin >= thresholds.breakFlagMin) {
                signals.push({
                    category: 'unexplained_halt',
                    label: 'Extended halt not attributed to a known stop',
                    weight: weights.corridorAdherenceAndStops,
                    score: weights.corridorAdherenceAndStops,
                    detail: `Stationary ${durMin.toFixed(0)} min from ${haltStart.timestamp}. No geofence match yet (see note below) — flagged for review.`,
                });
            }
            haltStart = null;
        }
    }



    // No movement detection
    //     This checks two conditions:
    // 1. More than fifteen GPS records were received.
    // 2. The total tracked distance is zero.

    if (trip.trackedKm === 0 && pings.length > 15) {
        signals.push({
            category: 'no_movement',
            label: 'Pings recorded but ~0 GPS distance',
            weight: weights.trackerVsPhoneMismatch,
            score: weights.trackerVsPhoneMismatch,
            detail: `${pings.length} pings logged but trackedKm is 0 — trip may not have actually run.`,
        });
    }

    return signals;
}

// async function draftQuestionWithAI(
//     trip: any,
//     signals: IDetectedSignal[],
//     score: number,
//     category: string
// ): Promise<{ title: string; options: string[] }> {


//     const prompt = `
// You are drafting a clarification question for a school transport admin dashboard.
// Trip ${trip._id} triggered these signals (category: ${category}, score ${score}/100):
// ${signals.map(s => `- ${s.label}: ${s.detail}`).join('\n')}

// Write ONE short, specific, non-accusatory question a staff member can answer in one tap,
// and 3 short answer options covering the likely explanations plus one "investigate further" option.

// Reply with ONLY valid JSON, no markdown fences:
// {"title": "...", "options": ["...", "...", "..."]}`.trim();

//     try {
//         const response = await genAI.models.generateContent({ model: GEMINI_MODEL, contents: prompt });
//         const raw = (response.text ?? '').trim().replace(/^```json|```$/g, '').trim();
//         const parsed = JSON.parse(raw);
//         if (parsed?.title && Array.isArray(parsed.options) && parsed.options.length) {
//             return { title: parsed.title, options: parsed.options };
//         }
//         throw new Error('AI response missing title/options');
//     } catch (err: any) {
//         console.error('Gemini drafting failed, using a templated fallback:', err?.message || err);
//         return {
//             title: `Trip ${trip._id} needs a review (${category.replace(/_/g, ' ')}).`,
//             options: ['Looks fine, accept', 'Not correct — investigate', 'Correct the record manually'],
//         };
//     }
// }



async function draftQuestionWithAI(
    trip: any,
    signals: IDetectedSignal[],
    score: number,
    category: string
): Promise<{ title: string; options: string[] }> {

    const tripDate = trip.tripStartedAt
        ? new Date(trip.tripStartedAt).toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
        })
        : 'Date unavailable';

    const prompt = `
You are drafting a clarification question for a school transport admin dashboard.

TRIP DETAILS:
- Daily Trip Number: ${trip?.dailyLogNo || "Not Available"}
- Trip ID: ${trip._id}
- Trip Date: ${tripDate}

ANOMALY DETAILS:
- Primary Category: ${category}
- Total Anomaly Score: ${score}/100

Detected Signals:
${signals.map(s => `- ${s.label}: ${s.detail}`).join('\n')}

INSTRUCTIONS:
1. Generate a clear, short, specific and non-accusatory question.
2. The question must have a meaningful title. Never return an empty title.
3. The question should help the administrator understand the detected anomaly.
4. Generate 3 short answer options covering likely explanations, including an option to investigate further.
5. Do not make accusations or assume misconduct.
6. Use the trip details for context.

Reply with ONLY valid JSON, no markdown fences:
{
    "title": "...",
    "options": ["...", "...", "..."]
}`.trim();

    try {
        // const response = await genAI.models.generateContent({
        const response = await callGeminiTracked(trip?.schoolId, {

            model: GEMINI_MODEL,
            contents: prompt
        });

        const raw = (response.text ?? '')
            .trim()
            .replace(/^```json|```$/g, '')
            .trim();

        const parsed = JSON.parse(raw);

        if (
            typeof parsed?.title === 'string' &&
            parsed.title.trim() &&
            Array.isArray(parsed.options) &&
            parsed.options?.length === 3 &&
            parsed.options?.every((option: unknown) =>
                typeof option === 'string' && option.trim()
            )
        ) {
            return {
                title: parsed.title.trim(),
                // options: parsed.options
                options: parsed.options.map((option: string) => option.trim())

            };
        }

        throw new Error('AI response missing valid title/options');

    } catch (err: any) {
        console.error(
            'Gemini drafting failed, using a templated fallback:',
            err?.message || err
        );

        return {
            title: `Trip ${trip.dailyLogNo} needs a review (${category.replace(/_/g, ' ')}).`,
            options: [
                'Looks fine, accept',
                'Not correct — investigate',
                'Correct the record manually'
            ]
        };
    }
}


const isClassificationRole = (
    role: IUserRole
): role is Exclude<ClassificationRole, null> => {
    return [
        "correspondent",
        "principal",
        "viceprincipal",
        "administrator",
    ].includes(role as Exclude<ClassificationRole, null>);
};


export const answerClassification = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const { classificationId } = req.params;
        const { selectedOptionId, selectedTypeId, note, rememberAsRule, perTrip } = req.body;

        if (!selectedOptionId) {
            return res.status(400).json({ ok: false, message: "selectedOptionId is required" });
        }

        const schoolId = new Types.ObjectId(req.user.schoolId);
        const question = await ClassificationModel.findOne({ _id: classificationId, schoolId });

        if (!question) {
            return res.status(404).json({ ok: false, message: "Clarification question not found" });
        }

        if (question.status !== "open" && question.status !== "escalated") {
            return res.status(409).json({ ok: false, message: `This question is already ${question.status}` });
        }

        // correspondent sees/answers everything (matches the prototype's vis() rule);
        // every other role may only answer what it was actually routed
        // const userRole = req.user.role as IUserRole;
        // const isAuthorised = userRole === "correspondent" || (question.routedRole ?? []).includes(userRole);


        const userRole = req.user.role as IUserRole;

        // const classificationRole = userRole as ClassificationRole;

        // const isAuthorised =
        //     userRole === "correspondent" ||
        //     (classificationRole !== null && question.routedRole?.includes(classificationRole));

        const isAuthorised =
            userRole === "correspondent" ||
            (isClassificationRole(userRole) &&
                (question.routedRole ?? []).includes(userRole));


        if (!isAuthorised) {
            return res.status(403).json({ ok: false, message: "This question is not routed to your role" });
        }

        const chosenOption = question.options?.find(o => o._id.toString() === selectedOptionId);
        if (!chosenOption) {
            return res.status(400).json({ ok: false, message: "selectedOptionId does not match any option on this question" });
        }

        let chosenType: { _id: Types.ObjectId; text: string } | undefined;
        if ((question.type?.length ?? 0) > 0 && chosenOption.text.startsWith('Yes')) {
            if (!selectedTypeId) {
                return res.status(400).json({ ok: false, message: "selectedTypeId is required for this option" });
            }
            chosenType = question.type?.find((t: any) => t._id.toString() === selectedTypeId) as { _id: Types.ObjectId; text: string } | undefined;

            if (!chosenType) {
                return res.status(400).json({ ok: false, message: "selectedTypeId does not match any type on this question" });
            }
        }


        if (question.perTripBreakdown && (!Array.isArray(perTrip) || perTrip.length === 0)) {
            return res.status(400).json({ ok: false, message: "This question requires a perTrip breakdown" });
        }

        question.answer = {
            selectedOption: { _id: chosenOption._id, text: chosenOption.text },
            ...(chosenType ? { selectedType: { _id: chosenType._id, text: chosenType.text } } : {}),
            note: note || undefined,
            answeredBy: new Types.ObjectId(req.user._id),
            answeredByRole: userRole,
            answeredAt: new Date(),
            perTrip: question.perTripBreakdown
                ? perTrip.map((p: any) => ({
                    tripId: new Types.ObjectId(p.tripId),
                    assignedDriverId: new Types.ObjectId(p.assignedDriverId),
                }))
                : undefined,
            rememberAsRule: !!rememberAsRule,
        };
        question.status = "resolved";

        if (question.refModel === 'GeofenceCandidateModel') {
            const candidate = await GeofenceCandidateModel.findById(question.refId);
            if (candidate) {
                const choice = chosenOption.text;
                if (choice.startsWith('Yes')) {

                    if (!chosenType) {
                        return res.status(400).json({ ok: false, message: "selectedTypeId is required to add this as a geofence" });
                    }

                    const geofence = await GeoFenceModel.create({
                        schoolId: candidate.schoolId,
                        name: note || `Auto-suggested ${candidate.kind}`,
                        // type: candidate.kind === 'point' ? 'Route stop' : 'Route corridor',
                        type: chosenType?.text || "Depot",
                        kind: candidate.kind,
                        location: candidate.location,
                        radiusM: candidate.radiusM,
                        routePath: candidate.routePath,
                        corridorWidthM: candidate.corridorWidthM,
                        isAutoGenerated: true,
                        createdBy: new Types.ObjectId(req.user._id),
                    });
                    candidate.status = 'approved';
                    candidate.resultingGeofenceId = geofence._id;
                } else if (choice.startsWith('No')) {
                    candidate.status = 'rejected';
                }
                else {
                    // "Wait for more trips" — reopen for counting, but gated by
                    // nextAskAt so it won't immediately re-ask on the very next trip
                    candidate.status = 'awaiting_recurrence';
                }
                await candidate.save();
            }
        }

        await question.save();

        await createAuditLog(req, {
            action: "update",
            module: "classification",
            targetId: question._id,
            description: `Q resolved by ${userRole}: "${chosenOption.text}" applied to ${question.refModel} ${question.refId}${note ? ` · note: ${note}` : ""}`,
            status: "success",
        });

        let createdRule = null;
        if (rememberAsRule) {
            let busId: Types.ObjectId | undefined;
            let dayOfWeek: number[] | undefined;

            if (question.refModel === "DailyTripLogModel") {
                const trip = await DailyTripLogModel.findById(question.refId).select("busId tripStartedAt date");
                if (trip) {
                    busId = trip.busId as Types.ObjectId;
                    dayOfWeek = [new Date(trip.tripStartedAt ?? trip.date).getDay()];
                }
            }

            const rule = await DetectionRuleModel.create({
                schoolId,
                description: `When: ${question.title.slice(0, 90)}${question.title.length > 90 ? "…" : ""} → "${chosenOption.text}"`,
                match: {
                    category: question.category,
                    busId,
                    dayOfWeek,
                },
                outcome: chosenOption.text,
                createdFromQuestionId: question._id,
                createdBy: new Types.ObjectId(req.user._id),
                hits: 0,
                active: true,
            });

            question.ruleId = rule._id;
            await question.save();

            await createAuditLog(req, {
                action: "create",
                module: "transportDetectionRule",
                targetId: rule._id,
                description: `Rule learned from ${question._id}: "${rule.description}"`,
                status: "success",
            });

            createdRule = rule;
        }

        return res.status(200).json({ ok: true, data: question, rule: createdRule });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error answering clarification question", error: err?.message });
    }
};




export const getAllClassifications = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const schoolId = new Types.ObjectId(req.user.schoolId);
        const userRole = req.user.role as IUserRole;
        const { status, severity, category, refModel } = req.query;

        const filter: Record<string, any> = { schoolId };

        // correspondent sees everything (matches the prototype's vis() rule);
        // every other role only sees questions actually routed to it
        if (userRole !== "correspondent") {
            filter.routedRole = userRole;
        }

        if (status) filter.status = status;
        if (severity) filter.severity = severity;
        if (category) filter.category = category;
        if (refModel) filter.refModel = refModel;

        const questions = await ClassificationModel.find(filter)
            .populate("answer.answeredBy", "name")
            .populate("ruleId", "description")
            .sort({ createdAt: -1 });

        return res.status(200).json({ ok: true, data: questions });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error fetching clarification questions", error: err?.message });
    }
};

export const getClassificationById = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const { classificationId } = req.params;
        const schoolId = new Types.ObjectId(req.user.schoolId);
        const userRole = req.user.role as IUserRole;

        const question = await ClassificationModel.findOne({ _id: classificationId, schoolId })
            .populate("answer.answeredBy", "name")
            .populate("ruleId", "description");

        if (!question) {
            return res.status(404).json({ ok: false, message: "Clarification question not found" });
        }

        // const isVisible = userRole === "correspondent" || (question.routedRole ?? []).includes(userRole);
        const isVisible =
            userRole === "correspondent" ||
            (isClassificationRole(userRole) &&
                (question.routedRole ?? []).includes(userRole));

        if (!isVisible) {
            return res.status(403).json({ ok: false, message: "This question is not routed to your role" });
        }

        return res.status(200).json({ ok: true, data: question });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error fetching clarification question", error: err?.message });
    }
};

export const deleteClassification = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const { classificationId } = req.params;
        const schoolId = new Types.ObjectId(req.user.schoolId);

        const question = await ClassificationModel.findOneAndDelete({ _id: classificationId, schoolId });

        if (!question) {
            return res.status(404).json({ ok: false, message: "Clarification question not found" });
        }

        await createAuditLog(req, {
            action: "delete",
            module: "classification",
            targetId: question._id,
            description: `Clarification question deleted: "${question.title.slice(0, 90)}${question.title.length > 90 ? "…" : ""}" (was ${question.status})`,
            status: "success",
        });

        return res.status(200).json({ ok: true, message: "Clarification question deleted", data: question });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error deleting clarification question", error: err?.message });
    }
};