import genAI from "../../../../config/geminiConfig.js";
import { Types } from "mongoose"
import { ClassificationModel } from "../../../../models/New_Model/transport_model/classification_model/classification.model.js";
import { DailyTripLogModel } from "../../../../models/New_Model/transport_model/dailyTrip.model.js";
import { GeofenceCandidateModel } from "../../../../models/New_Model/transport_model/geofenceCandidate.model.js";
import { GEMINI_MODEL } from "../classification_controller/classification.controller.js";
import { DEFAULT_THRESHOLDS, TransportDetectionConfigModel } from "../../../../models/New_Model/transport_model/transportDetectionThreshold.model.js";
import { LocationLogModel } from "../../../../models/New_Model/transport_model/locationLog.model.js";
import GeoFenceModel, { TYPE_TO_TAG, type GeofenceType } from "../../../../models/New_Model/transport_model/geoFence.model.js";
import { BusModel } from "../../../../models/New_Model/transport_model/bus.model.js";
import { DriverModel } from "../../../../models/New_Model/transport_model/driver.model.js";
import UserModel from "../../../../models/New_Model/UserModel/userModel.model.js";
import { callGeminiTracked } from "../../monthlyUsage_controller/monthlyUsage.controller.js";

const MERGE_RADIUS_M = 70; // "same place/road" tolerance for matching against existing candidates


// It calculates the distance between those two locations.
// Because  system needs to know:
// - Is this bus stopping near an existing stop?
// - Is this candidate location within MERGE_RADIUS_M mentioned metres (currently 70 meters)  of another candidate?
// - How far did the bus travel between two GPS records?
// Returns the distance in metres.
function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000, toRad = (d: number) => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

// perpendicular distance from a point to a line segment, flat-earth approx (fine at city scale)
// This function calculates the distance between a GPS point and a line segment (a small section of a road).
// Returns the distance between the GPS point and the closest point on the segment.
function distToSegmentM(p: [number, number], a: [number, number], b: [number, number]): number {
    const [px, py] = p, [ax, ay] = a, [bx, by] = b;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const projLng = ax + t * dx, projLat = ay + t * dy;
    return haversineM(py, px, projLat, projLng);
}


// This checks whether a newly discovered stopping location is close to an existing candidate.
function isSamePoint(existing: any, lng: number, lat: number): boolean {
    if (!existing.location?.coordinates) return false; // malformed/legacy doc, never matches
    const [elng, elat] = existing.location.coordinates;
    return haversineM(lat, lng, elat, elng) <= MERGE_RADIUS_M;
}



// function isSameCorridor(existing: any, newCoords: [number, number][]): boolean {
//     const eCoords: [number, number][] = existing.routePath.coordinates;
//     const eStart = eCoords[0]!, eEnd = eCoords[eCoords.length - 1]!;
//     const nStart = newCoords[0]!, nEnd = newCoords[newCoords.length - 1]!;


// This function checks whether a newly discovered route matches an existing corridor candidate.
// - eCoords = existing candidate route coordinates.
// - nStart = starting coordinate of the new route.
// - nEnd = ending coordinate of the new route.
// - eStart = starting coordinate of the existing route.
// - eEnd = ending coordinate of the existing route.
// This checks whether both routes have approximately the same starting and ending locations.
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


// Its responsibility is to check whether a GPS location already belongs to one of the school's registered geofences.
async function isPingMatched(lat: number, lng: number, geofences: any[]): Promise<boolean> {
    for (const g of geofences) {
        if (g.kind === 'point') {
            // eg:
            // {
            //     kind: "point",
            //         location: {
            //         coordinates: [80.2707, 13.0827]
            //     },
            //     radiusM: 75
            // }
            //  The system calculates the distance between the bus and the registered bus stop.

            // If the bus is within 75 metres:
            // then it returns true which means That GPS record is already covered by an existing geofence.
            if (!g.location?.coordinates || !g.radiusM) continue; // malformed/legacy doc, skip
            const [glng, glat] = g.location.coordinates;
            if (haversineM(lat, lng, glat, glng) <= g.radiusM) return true;
        } else if (g.kind === 'corridor') {

            // eg: 
            // {
            //     kind: "corridor",
            //         routePath: {
            //         coordinates: [
            //             [80.2700, 13.0820],
            //             [80.2710, 13.0830],
            //             [80.2720, 13.0840]
            //         ]
            //     },
            //     corridorWidthM: 150
            // }
            // The system checks the GPS point against each individual line segment.
            // If the GPS point is within 150 metres of any segment, it returns true.
            // If the GPS point doesn't match any active point or corridor geofence, it returns false.
            // true = This location is already covered by a registered geofence.
            // false = This location is not covered by any registered geofence.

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



        // the system has GPS records arranged by time.

        //         Suppose the bus travels like this:
        // GPS ping	    Location	        Existing geofence match?
        // Ping 1	Registered route	        Yes
        // Ping 2	Registered route	        Yes
        // Ping 3	Unknown road	            No
        // Ping 4	Unknown road	            No
        // Ping 5	Unknown road	            No
        // Ping 6	Registered route	        Yes
        // Ping 7	Unknown location	        No
        // Ping 8	Unknown location	        No
        // Ping 9	Registered route	        Yes

        const segments: { pings: any[] }[] = [];
        let current: any[] = [];
        for (const p of pings) {
            // When Ping 1 arrives:
            // It returns true.
            // Because the location is already registered, nothing is added.

            // When Ping 3 arrives:
            // matched becomes false.
            // so Ping 3 is added to the current unknown segment.
            // The same happens with Ping 4 and Ping 5.
            const matched = await isPingMatched(p.lat, p.lng, geofences);
            if (!matched) current.push(p);
            else if (current.length) { segments.push({ pings: current }); current = []; }
        }

        //  Ping	Geofence match?	Action
        // Ping 1	Yes	Skip
        // Ping 2	Yes	Skip
        // Ping 3	No	Add to Segment 1
        // Ping 4	No	Add to Segment 1
        // Ping 5	No	Add to Segment 1
        // Ping 6	Yes	Finish Segment 1
        // Ping 7	No	Add to Segment 2
        // Ping 8	No	Add to Segment 2
        // Ping 9	Yes	Finish Segment 2

        // segments = [
        //     { pings: [ping3, ping4, ping5] },
        //     { pings: [ping7, ping8] }
        // ];

        if (current.length) segments.push({ pings: current });

        for (const seg of segments) {
            const pts = seg.pings;
            // pts = [
            //     { lat: 13.080, lng: 80.270, timestamp: "..." },
            //     { lat: 13.081, lng: 80.271, timestamp: "..." },
            //     { lat: 13.082, lng: 80.272, timestamp: "..." }
            // ];

            // now we need to determind Is this segment a stopping location or a road/route?

            // Let's say:
            // - First GPS record: 10:00 AM.
            // - Last GPS record: 10:08 AM.
            // durationMin = 8;

            // This tells you how much time passed between the first and last GPS records in that segment.

            const durationMin = (new Date(pts[pts.length - 1].timestamp).getTime() - new Date(pts[0].timestamp).getTime()) / 60000;
            let pathLenM = 0;

            // lets say 
            // Ping 3 → Ping 4 = 120 m
            // Ping 4 → Ping 5  =  180 m
            // Total pathLenM =     300 m


            for (let i = 1; i < pts.length; i++) pathLenM += haversineM(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);

            // segment 1: ping 3 , 4, 5
            //  0 + 120 + 180 = 300
            // pathKenM becomes 300 meters

            // segment 2:  Ping 7 and Ping 8.
            // Suppose their distance is 30 metres.
            // 30 < 50 → true

            const mostlyStationary = pathLenM < 50;
            if (mostlyStationary) {
                // Dwell means how long the bus stays in one place.
                // minUnmatchedPointDwellMin 
                if (durationMin < thresholds.minUnmatchedPointDwellMin) continue;
                const centroid = pts[Math.floor(pts.length / 2)];
                await upsertCandidate(trip.schoolId, 'point', {
                    location: { type: 'Point', coordinates: [centroid.lng, centroid.lat] },
                    radiusM: thresholds.defaultPointRadiusM,
                }, trip._id, thresholds);
            } else {
                // 300 / 1000 = 0.3 km
                // If the minimum corridor threshold is 0.3 km, this segment passes the distance check.
                if (pathLenM / 1000 < thresholds.minUnmatchedCorridorKm) continue;

                // It then creates the route coordinates:
                // Those coordinates are used to create a possible new corridor candidate.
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


// - Insert: Create a new candidate if one doesn't already exist.
// - Update: Update an existing candidate if a matching one is found.
async function upsertCandidate(
    schoolId: any,
    kind: 'point' | 'corridor',
    geometry: any,
    tripId: any,
    thresholds: typeof DEFAULT_THRESHOLDS
) {
    const existingCandidates = await GeofenceCandidateModel.find({ schoolId, kind });

    //     Suppose the database already contains:
    // Candidate	Type	Location
    // Candidate A	point	Unknown stop near Location X
    // Candidate B	corridor	Unknown road from A to B
    // Candidate C	point	Unknown stop near Location Y

    // This checks whether the newly discovered candidate matches an existing candidate.
    // There are two possibilities.
    // Case A: If it is a point candidate
    //     That function checks whether the new point is within 100 metres of an existing candidate.
    //  it calls isSamePoint(...)
    // For example:
    // - Existing candidate location: Location X.
    // - New candidate location: 60 metres away from Location X.
    // - Merge radius: 70 metres.
    // Since 60 metres is within 70 metres, it considers them the same candidate.

    // Case B: If it is a corridor candidate
    // That function compares the starting and ending coordinates of the existing and newly discovered paths.
    //     it calls isSameCorridor(....)
    //     That function compares the starting and ending coordinates of the existing and newly discovered paths.
    //     It checks both directions:
    //     - Same direction: Start matches start, end matches end.
    // - Reverse direction: Start matches end, end matches start.
    // If either matches within 70 metres, it considers them the same corridor.
    const match = existingCandidates.find(c =>
        kind === 'point'
            ? isSamePoint(c, geometry.location.coordinates[0], geometry.location.coordinates[1])
            : isSameCorridor(c, geometry.routePath.coordinates)
    );


    // Case A
    // What if no matching candidate exists?
    //  Let's use Segment 1.

    // Suppose Ping 3, 4, 5 produced a corridor, but the database doesn't contain any matching corridor.
    // so it will be creating the corridor 
    // in the route path it will have the Coordinates from Ping 3, 4, 5


    let candidate = match;
    if (!candidate) {
        candidate = await GeofenceCandidateModel.create({
            schoolId, kind, ...geometry, occurrenceCount: 1, tripIds: [tripId], status: 'awaiting_recurrence',
        });
        return;
    }



    // Case B
    // What if the candidate already exists?
    // Now imagine another bus trip travels through the same unknown corridor.
    // Segment 1 from this new trip is passed into upsertCandidate().
    // This time, isSameCorridor() finds Candidate A.
    // candidate got matched 
    // Now candidate contains the existing database document.
    // so the belwo condition get executed 
    // so the below code does one thign that if the trip 2  is getting travelled through
    //  the same corridor then it will add the tripid and increament the occcurence

    // Suppose the existing candidate has:
    // Field	            Before
    // occurrenceCount	    1
    // tripIds              [Trip 101]

    //  afte the below code executed it becomes 
    //    Field	             After
    // occurrenceCount	      2
    // tripIds          [Trip 101, Trip 102]

    if (!candidate.tripIds.some((t: any) => t.equals(tripId))) {
        candidate.tripIds.push(tripId);
        candidate.occurrenceCount += 1;
    }


    // if (candidate.status === 'awaiting_recurrence' && candidate.occurrenceCount >= thresholds.minRecurrenceForRouteSuggestion) {
    //     const drafted = await draftGeofenceCandidateQuestion(candidate);

    // lets assume 
    // minRecurrenceForRouteSuggestion = 2;
    // candidate.timesAsked = 0;

    // nextAskAt = 2 * (0 + 1) 
    // nextAskAt = 2  

    // Trip	        occurrenceCount	    timesAsked	    nextAskAt	    Ask Gemini?
    // Trip 101	        1	                0	            2	            No
    // Trip 102	        2	                0	            2	            Yes

    // so now for the trip 102 the below condition gets executed 

    const nextAskAt = thresholds.minRecurrenceForRouteSuggestion * (candidate.timesAsked + 1);
    if (candidate.status === 'awaiting_recurrence' && candidate.occurrenceCount >= nextAskAt) {
        const drafted = await draftGeofenceCandidateQuestion(candidate, tripId);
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

            // type: kind === 'point'
            //     ? [
            //         { text: 'School' },
            //         { text: 'Depot' },
            //         { text: 'Workshop' },
            //         { text: 'Fuel pump' },
            //         { text: 'Route stop' },
            //         { text: 'Home' },
            //         { text: 'Approved halt (meal)' },
            //     ]
            //     : [
            //         { text: 'Route corridor' },
            //     ],

            //  instead of hardcoding in the above method i have made like this below 
            type: (Object.keys(TYPE_TO_TAG) as GeofenceType[])
                .filter(t => kind === 'point' ? t !== 'Route corridor' : t === 'Route corridor')
                .map(text => ({ text })),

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


// async function draftGeofenceCandidateQuestion(candidate: any): Promise<{ title: string }> {
//     const prompt = `
// A school bus has travelled an unrecognised ${candidate.kind === 'point' ? 'stopping point' : 'path'} ${candidate.occurrenceCount} time(s), not matching any known school route or place.
// Write ONE short, specific question asking an admin whether to add this as a new ${candidate.kind === 'point' ? 'stop' : 'route'}.
// Reply with ONLY valid JSON, no markdown fences:
// {"title": "..."}`.trim();
//     try {
//         const response = await genAI.models.generateContent({ model: GEMINI_MODEL, contents: prompt });
//         const raw = (response.text ?? '').trim().replace(/^```json|```$/g, '').trim();
//         const parsed = JSON.parse(raw);
//         if (parsed?.title) return { title: parsed.title };
//         throw new Error('missing title');
//     } catch (err: any) {
//         console.error('Gemini drafting failed, using templated fallback:', err?.message || err);
//         return { title: `Bus travelled an unrecognised ${candidate.kind === 'point' ? 'stop' : 'route'} ${candidate.occurrenceCount} times. Add it?` };
//     }
// }

async function draftGeofenceCandidateQuestion(candidate: any, tripId: any): Promise<{ title: string }> {
    const trip = await DailyTripLogModel.findById(tripId).lean();
    const bus = trip?.busId ? await BusModel.findById(trip.busId).lean() : null;
    const driver = trip?.driverId ? await UserModel.findById(trip.driverId).lean() : null;

    // Adjust these field names to whatever your Bus/Driver schemas actually use
    // (e.g. bus.regNumber / bus.busNumber, driver.name)
    const busLabel = bus ? `${bus.registrationNo ?? 'Unnamed bus'} (${bus._id})` : 'Unknown bus';
    const driverLabel = driver?.userName ?? 'Unknown driver';

    const tripDate = trip?.tripStartedAt
        ? new Date(trip.tripStartedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
        : 'Date unavailable';

    const dailyLogRef = trip?.dailyLogNo ?? trip?._id ?? 'N/A';

    const prompt = `
A school bus has travelled an unrecognised ${candidate.kind === 'point' ? 'stopping point' : 'path'} ${candidate.occurrenceCount} time(s), not matching any known school route or place.

MOST RECENT OCCURRENCE:
- Bus: ${busLabel}
- Driver: ${driverLabel}
- Daily Trip Number: ${dailyLogRef}
- Trip Date: ${tripDate}

Write ONE short, specific question asking an admin whether to add this as a new ${candidate.kind === 'point' ? 'stop' : 'route'}.


The title MUST explicitly include all four of these exact values, not paraphrased or summarized:
1. The bus name/number: ${busLabel}
2. The driver's name: ${driverLabel}
3. The daily trip number: ${dailyLogRef}
4. The trip date: ${tripDate}

so the admin immediately knows which trip this concerns.

This bus/driver reflects only the most recent trip that triggered this review — do not claim it is the only bus involved.

Reply with ONLY valid JSON, no markdown fences:
{"title": "..."}`.trim();

    try {
        // const response = await genAI.models.generateContent({ model: GEMINI_MODEL, contents: prompt });
        const response = await callGeminiTracked(trip?.schoolId!, { model: GEMINI_MODEL, contents: prompt });
        const raw = (response.text ?? '').trim().replace(/^```json|```$/g, '').trim();
        const parsed = JSON.parse(raw);
        if (parsed?.title) return { title: parsed.title };
        throw new Error('missing title');
    } catch (err: any) {
        console.error('Gemini drafting failed, using templated fallback:', err?.message || err);
        return {
            title: `${busLabel}, driven by ${driverLabel}, travelled an unrecognised ${candidate.kind === 'point' ? 'stop' : 'route'} ${candidate.occurrenceCount} time(s), most recently on ${tripDate} (Trip ${dailyLogRef}). Add it?`,
        };
    }
}