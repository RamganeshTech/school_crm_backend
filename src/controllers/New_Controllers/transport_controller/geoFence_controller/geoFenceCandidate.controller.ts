import genAI from "../../../../config/geminiConfig.js";
import { Types } from "mongoose"
import { ClassificationModel } from "../../../../models/New_Model/transport_model/classification_model/classification.model.js";
import { DailyTripLogModel } from "../../../../models/New_Model/transport_model/dailyTrip.model.js";
import { GeofenceCandidateModel } from "../../../../models/New_Model/transport_model/geofenceCandidate.model.js";
import { GEMINI_MODEL } from "../classification_controller/classification.controller.js";
import { DEFAULT_THRESHOLDS, TransportDetectionConfigModel } from "../../../../models/New_Model/transport_model/transportDetectionThreshold.model.js";
import { LocationLogModel } from "../../../../models/New_Model/transport_model/locationLog.model.js";
import GeoFenceModel from "../../../../models/New_Model/transport_model/geoFence.model.js";

const MERGE_RADIUS_M = 100; // "same place/road" tolerance for matching against existing candidates

// const round = (n: number) => Math.round(n * 1000) / 1000; // ~111m grid cell, enough to cluster repeats


// export function pointSignature(lng: number, lat: number): string {
//     return `pt:${round(lat)},${round(lng)}`;
// }

// export function corridorSignature(coords: number[][]): string {
//     const start = coords[0], end = coords[coords.length - 1], mid = coords[Math.floor(coords.length / 2)];
//     return `cor:${round(start[1])},${round(start[0])}|${round(mid[1])},${round(mid[0])}|${round(end[1])},${round(end[0])}`;
// }


function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000, toRad = (d: number) => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

// perpendicular distance from a point to a line segment, flat-earth approx (fine at city scale)
function distToSegmentM(p: [number, number], a: [number, number], b: [number, number]): number {
    const [px, py] = p, [ax, ay] = a, [bx, by] = b;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const projLng = ax + t * dx, projLat = ay + t * dy;
    return haversineM(py, px, projLat, projLng);
}


// function isSamePoint(existing: any, lng: number, lat: number): boolean {
//     const [elng, elat] = existing.location.coordinates;
//     return haversineM(lat, lng, elat, elng) <= MERGE_RADIUS_M;
// }

function isSamePoint(existing: any, lng: number, lat: number): boolean {
    if (!existing.location?.coordinates) return false; // malformed/legacy doc, never matches
    const [elng, elat] = existing.location.coordinates;
    return haversineM(lat, lng, elat, elng) <= MERGE_RADIUS_M;
}



// function isSameCorridor(existing: any, newCoords: [number, number][]): boolean {
//     const eCoords: [number, number][] = existing.routePath.coordinates;
//     const eStart = eCoords[0]!, eEnd = eCoords[eCoords.length - 1]!;
//     const nStart = newCoords[0]!, nEnd = newCoords[newCoords.length - 1]!;


function isSameCorridor(existing: any, newCoords: [number, number][]): boolean {
    if (!existing.routePath?.coordinates?.length) return false; // malformed/legacy doc, never matches
    const eCoords: [number, number][] = existing.routePath.coordinates;
    const eStart = eCoords[0]!, eEnd = eCoords[eCoords.length - 1]!;
    const nStart = newCoords[0]!, nEnd = newCoords[newCoords.length - 1]!;

    const sameDir =
        haversineM(eStart[1], eStart[0], nStart[1], nStart[0]) <= MERGE_RADIUS_M &&
        haversineM(eEnd[1], eEnd[0], nEnd[1], nEnd[0]) <= MERGE_RADIUS_M;
    const reversed =
        haversineM(eStart[1], eStart[0], nEnd[1], nEnd[0]) <= MERGE_RADIUS_M &&
        haversineM(eEnd[1], eEnd[0], nStart[1], nStart[0]) <= MERGE_RADIUS_M;

    return sameDir || reversed;
}

// async function isPingMatched(lat: number, lng: number, geofences: any[]): Promise<boolean> {
//     for (const g of geofences) {
//         if (g.kind === 'point') {
//             const [glng, glat] = g.location.coordinates;
//             if (haversineM(lat, lng, glat, glng) <= g.radiusM) return true;
//         } else {
//             const coords: [number, number][] = g.routePath.coordinates;
//             for (let i = 1; i < coords.length; i++) {
//                 const a = coords[i - 1]!, b = coords[i]!;
//                 if (distToSegmentM([lng, lat], a, b) <= g.corridorWidthM) return true;
//             }
//         }
//     }
//     return false;
// }

async function isPingMatched(lat: number, lng: number, geofences: any[]): Promise<boolean> {
    for (const g of geofences) {
        if (g.kind === 'point') {
            if (!g.location?.coordinates || !g.radiusM) continue; // malformed/legacy doc, skip
            const [glng, glat] = g.location.coordinates;
            if (haversineM(lat, lng, glat, glng) <= g.radiusM) return true;
        } else if (g.kind === 'corridor') {
            if (!g.routePath?.coordinates?.length || !g.corridorWidthM) continue; // malformed/legacy doc, skip
            const coords: [number, number][] = g.routePath.coordinates;
            for (let i = 1; i < coords.length; i++) {
                const a = coords[i - 1]!, b = coords[i]!;
                if (distToSegmentM([lng, lat], a, b) <= g.corridorWidthM) return true;
            }
        }
    }
    return false;
}

export async function runGeofenceCandidateDetection(tripId: Types.ObjectId | string): Promise<void> {
    try {
        const trip = await DailyTripLogModel.findById(tripId);
        if (!trip) return;

        // const config = await TransportDetectionConfigModel.findOne({ schoolId: trip.schoolId });
        // const thresholds = config?.thresholds ?? DEFAULT_THRESHOLDS;

        const config = await TransportDetectionConfigModel.findOne({ schoolId: trip.schoolId });
        const thresholds = { ...DEFAULT_THRESHOLDS, ...((config?.thresholds as any)?.toObject() ?? {}) };

        const [pings, geofences] = await Promise.all([
            LocationLogModel.find({ tripId: trip._id }).sort({ timestamp: 1 }).lean(),
            GeoFenceModel.find({ schoolId: trip.schoolId, isActive: true }).lean(),
        ]);
        if (!pings.length) return;

        const segments: { pings: any[] }[] = [];
        let current: any[] = [];
        for (const p of pings) {
            const matched = await isPingMatched(p.lat, p.lng, geofences);
            if (!matched) current.push(p);
            else if (current.length) { segments.push({ pings: current }); current = []; }
        }
        if (current.length) segments.push({ pings: current });

        for (const seg of segments) {
            const pts = seg.pings;
            const durationMin = (new Date(pts[pts.length - 1].timestamp).getTime() - new Date(pts[0].timestamp).getTime()) / 60000;
            let pathLenM = 0;
            for (let i = 1; i < pts.length; i++) pathLenM += haversineM(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);

            const mostlyStationary = pathLenM < 50;
            if (mostlyStationary) {
                if (durationMin < thresholds.minUnmatchedPointDwellMin) continue;
                const centroid = pts[Math.floor(pts.length / 2)];
                await upsertCandidate(trip.schoolId, 'point', {
                    location: { type: 'Point', coordinates: [centroid.lng, centroid.lat] },
                    radiusM: thresholds.defaultPointRadiusM,
                }, trip._id, thresholds);
            } else {
                if (pathLenM / 1000 < thresholds.minUnmatchedCorridorKm) continue;
                const coords: [number, number][] = pts.map(p => [p.lng, p.lat]);
                await upsertCandidate(trip.schoolId, 'corridor', {
                    routePath: { type: 'LineString', coordinates: coords },
                    corridorWidthM: thresholds.defaultCorridorWidthM,
                }, trip._id, thresholds);
            }
        }
        // } catch (err: any) {
        //     console.error('runGeofenceCandidateDetection failed (trip still closes normally):', err?.message || err);
        // }

    } catch (err: any) {
        console.error('runGeofenceCandidateDetection failed (trip still closes normally):', err?.message || err, { tripId });
    }
}

async function upsertCandidate(
    schoolId: any,
    kind: 'point' | 'corridor',
    geometry: any,
    tripId: any,
    thresholds: typeof DEFAULT_THRESHOLDS
) {
    const existingCandidates = await GeofenceCandidateModel.find({ schoolId, kind });

    const match = existingCandidates.find(c =>
        kind === 'point'
            ? isSamePoint(c, geometry.location.coordinates[0], geometry.location.coordinates[1])
            : isSameCorridor(c, geometry.routePath.coordinates)
    );

    let candidate = match;
    if (!candidate) {
        candidate = await GeofenceCandidateModel.create({
            schoolId, kind, ...geometry, occurrenceCount: 1, tripIds: [tripId], status: 'awaiting_recurrence',
        });
        return;
    }

    if (!candidate.tripIds.some((t: any) => t.equals(tripId))) {
        candidate.tripIds.push(tripId);
        candidate.occurrenceCount += 1;
    }


    // if (candidate.status === 'awaiting_recurrence' && candidate.occurrenceCount >= thresholds.minRecurrenceForRouteSuggestion) {
    //     const drafted = await draftGeofenceCandidateQuestion(candidate);

    const nextAskAt = thresholds.minRecurrenceForRouteSuggestion * (candidate.timesAsked + 1);
    if (candidate.status === 'awaiting_recurrence' && candidate.occurrenceCount >= nextAskAt) {
        const drafted = await draftGeofenceCandidateQuestion(candidate);
        const classification = await ClassificationModel.create({
            schoolId,
            category: kind === 'point' ? 'unmatched_point' : 'unmatched_corridor',
            severity: 'medium',
            routedRole: ['administrator'],
            refModel: 'GeofenceCandidateModel',
            refId: candidate._id,
            title: drafted.title,
            options: [
                { text: `Yes, add as a new ${kind === 'point' ? 'stop' : 'route'}` },
                { text: 'No, ignore' },
                { text: 'Wait for more trips' },
            ],
            misuseScore: 0,
            status: 'open',
            generatedBy: 'ai',
        });
        candidate.status = 'pending';
        candidate.classificationId = classification._id;
        candidate.timesAsked += 1;

    }
    await candidate.save();
}


async function draftGeofenceCandidateQuestion(candidate: any): Promise<{ title: string }> {
    const prompt = `
A school bus has travelled an unrecognised ${candidate.kind === 'point' ? 'stopping point' : 'path'} ${candidate.occurrenceCount} time(s), not matching any known school route or place.
Write ONE short, specific question asking an admin whether to add this as a new ${candidate.kind === 'point' ? 'stop' : 'route'}.
Reply with ONLY valid JSON, no markdown fences:
{"title": "..."}`.trim();
    try {
        const response = await genAI.models.generateContent({ model: GEMINI_MODEL, contents: prompt });
        const raw = (response.text ?? '').trim().replace(/^```json|```$/g, '').trim();
        const parsed = JSON.parse(raw);
        if (parsed?.title) return { title: parsed.title };
        throw new Error('missing title');
    } catch (err: any) {
        console.error('Gemini drafting failed, using templated fallback:', err?.message || err);
        return { title: `Bus travelled an unrecognised ${candidate.kind === 'point' ? 'stop' : 'route'} ${candidate.occurrenceCount} times. Add it?` };
    }
}