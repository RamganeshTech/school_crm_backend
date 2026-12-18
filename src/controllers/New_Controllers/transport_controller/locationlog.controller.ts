import { Types } from "mongoose";
import type { Response } from "express";
import type { RoleBasedRequest } from "../../../utils/types.js";
import { DailyTripLogModel } from "../../../models/New_Model/transport_model/dailyTrip.model.js";
import { createAuditLog } from "../audit_controllers/audit.controllers.js";
import { LocationLogModel } from "../../../models/New_Model/transport_model/locationLog.model.js";
import { getIO } from "../../../config/socket.js";
import { runTripAnomalyAnalysisClassfication } from "./classification_controller/classification.controller.js";
import UserModel from "../../../models/New_Model/UserModel/userModel.model.js";
import { runGeofenceCandidateDetection } from "./geoFence_controller/geoFenceCandidate.controller.js";
import { TransportDetectionConfigModel } from "../../../models/New_Model/transport_model/transportDetectionThreshold.model.js";
import GeoFenceModel from "../../../models/New_Model/transport_model/geoFence.model.js";
import SchoolModel from "../../../models/New_Model/SchoolModel/schoolModel.model.js";


const MIN_ACCURACY_METERS = 50;
const MIN_MOVE_METERS = 15;
const DEDUPE_WINDOW_MS = 2 * 60 * 1000;


function haversineKm(p1: { lat: number; lng: number }, p2: { lat: number; lng: number }) {
    const R = 6371;
    const dLat = (p2.lat - p1.lat) * Math.PI / 180;
    const dLng = (p2.lng - p1.lng) * Math.PI / 180;
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function handleLocationPing(data: {
    tripId: string; busId: string; lat: number; lng: number; speed: number; accuracy: number; timestamp: string; callerSchoolId: string;

}) {
    try {
        const trip = await DailyTripLogModel.findById(data.tripId);
        if (!trip || trip.tripStatus !== "ongoing") return;

        // reject pings whose socket school doesn't match the trip's school
        if (trip.schoolId.toString() !== data.callerSchoolId) {

            console.warn(`Location ping rejected: school mismatch for trip ${data.tripId}`);
            console.warn(`school id from the trip ${trip.schoolId}`);
            console.warn(`school id from the callerSchoolId  ${data.callerSchoolId}`);
            return;
        }


        const point = { lat: data.lat, lng: data.lng };
        let usedForDistance = true;

        if (data.accuracy > MIN_ACCURACY_METERS) {
            usedForDistance = false;
            // } else if (trip.lastTrackedPoint) {
        } else if (trip.lastTrackedPoint?.lat !== undefined && trip.lastTrackedPoint?.lng !== undefined) {

            const segKm = haversineKm(trip.lastTrackedPoint, point);
            if (segKm * 1000 >= MIN_MOVE_METERS) {
                trip.trackedKm += segKm;
                trip.lastTrackedPoint = { ...point, timestamp: new Date(data.timestamp) };
            } else {
                usedForDistance = false;
            }
        } else {
            trip.lastTrackedPoint = { ...point, timestamp: new Date(data.timestamp) };
        }

        trip.lastLocation = { ...point, speed: data.speed, timestamp: new Date(data.timestamp) };
        await trip.save();

        await LocationLogModel.create({
            schoolId: trip.schoolId,
            tripId: trip._id, busId: data.busId, ...point,
            speed: data.speed, accuracy: data.accuracy, timestamp: data.timestamp, usedForDistance,
        });

        try {
            const io = getIO();
            io.to(trip.schoolId.toString()).emit("location:update", {
                busId: data.busId,
                tripId: trip._id,
                lat: point.lat,
                lng: point.lng,
                speed: data.speed,
                trackedKm: trip.trackedKm,
                timestamp: data.timestamp,
            });

            io.to(`bus:${data.busId}`).emit("location:update", {
                busId: data.busId,
                tripId: trip._id,
                lat: point.lat,
                lng: point.lng,
                speed: data.speed,
                trackedKm: trip.trackedKm,
                timestamp: data.timestamp,
            });

        } catch (socketError) {
            console.error("Socket emission failed, but location ping was saved:", socketError);
        }
    } catch (error: any) {
        // never throw from a socket handler — it would crash the connection, not return an HTTP error
        console.error("handleLocationPing failed:", error?.message || error);
    }
}

export async function handleLocationPingV1(req: RoleBasedRequest, res: Response) {
    try {
        const schoolId  = req.user?.schoolId;
        const { tripId, busId, lat, lng, speed, accuracy, timestamp } = req.body;

        const trip = await DailyTripLogModel.findById(tripId);

        if (trip?.schoolId?.toString() !== schoolId) {

            console.warn(`Location ping rejected: school mismatch for trip ${tripId}`);
            console.warn(`school id from the trip ${trip?.schoolId}`);
            console.warn(`school id from the payload  ${schoolId}`);
            return;
        }


        if (!trip || trip.tripStatus !== "ongoing")
            return res.status(404).json({ ok: false, reason: "trip_not_ongoing" });

        if (trip.schoolId.toString() !== String(schoolId))
            return res.status(403).json({ ok: false, reason: "school_mismatch" });

        const point = { lat, lng };
        let usedForDistance = true;
        const pingTime = new Date(timestamp);

        if (accuracy > MIN_ACCURACY_METERS) {
            usedForDistance = false;
        } else if (trip.lastTrackedPoint?.lat !== undefined && trip.lastTrackedPoint?.lng !== undefined) {
            const lastTime = trip.lastTrackedPoint.timestamp ? new Date(trip.lastTrackedPoint.timestamp) : null;
            if (lastTime && pingTime <= lastTime) {
                // stale/out-of-order ping from buffered retry — don't touch distance
                usedForDistance = false;
            } else {
                const segKm = haversineKm(trip.lastTrackedPoint, point);
                if (segKm * 1000 >= MIN_MOVE_METERS) {
                    trip.trackedKm += segKm;
                    trip.lastTrackedPoint = { ...point, timestamp: pingTime };
                } else {
                    usedForDistance = false;
                }
            }
        } else {
            trip.lastTrackedPoint = { ...point, timestamp: pingTime };
        }

        trip.lastLocation = { ...point, speed, timestamp: pingTime };
        await trip.save();

         const locationLog = await LocationLogModel.create({
            schoolId: trip.schoolId,
            tripId: trip._id, busId, ...point,
            speed, accuracy, timestamp, usedForDistance,
        });

        console.log("===============START =========================")
                console.log(`📍 [LOCATION LOG CREATED] id=${locationLog._id} tripId=${trip._id} busId=${busId} lat=${point.lat} lng=${point.lng} speed=${speed} accuracy=${accuracy} usedForDistance=${usedForDistance} timestamp=${timestamp}`);
                console.log(`✅ [LOCATION LOG FULL INFO] LOCAITON DATA ,,, 
                    ${locationLog}
                    ,,,,,,,,,,,,
                    `);

        console.log("===============END =========================")

        try {
            const io = getIO();
            io.to(trip.schoolId.toString()).emit("location:update", {
                busId, tripId: trip._id, lat: point.lat, lng: point.lng,
                speed, trackedKm: trip.trackedKm, timestamp,
            });
            io.to(`bus:${busId}`).emit("location:update", {
                busId, tripId: trip._id, lat: point.lat, lng: point.lng,
                speed, trackedKm: trip.trackedKm, timestamp,
            });
        } catch (socketError) {
            console.error("Socket emission failed, but ping was saved:", socketError);
        }

        return res.status(200).json({ ok: true, message: "location pinged successfully" });
    } catch (error: any) {
        console.error("handleLocationPingV1 failed:", error?.message || error);
        return res.status(500).json({ ok: false, message: error?.message || "handleLocationPingV1 failed" });
    }
}

// ---------- shared core: trip creation ----------
async function createTripCore(
    req: RoleBasedRequest,
    params: { schoolId: Types.ObjectId | string; busId: string; enteredBy: string; academicYear: string; startSource: "manual" | "auto_geofence" }
) {
    const { schoolId, busId, enteredBy, academicYear, startSource } = params;

    const existing = await DailyTripLogModel.findOne({ busId, tripStatus: "ongoing" });
    if (existing) return { conflict: true as const, tripId: existing._id };

    const trip = await DailyTripLogModel.create({
        schoolId,
        busId,
        enteredBy,
        driverId: enteredBy,
        academicYear,
        date: new Date(),
        notes: startSource === "auto_geofence" ? "auto-started by geofence (driver did not press Start)" : "created by the driver",
        tripStatus: "ongoing",
        tripStartedAt: new Date(),
        trackedKm: 0,
        startSource,
    });

    // await createAuditLog(req, {
    //     action: "create", module: "dailyTripLog", targetId: trip._id,
    //     description: `daily trip log created (${trip._id}) · source: ${startSource}`,
    //     status: "success",
    // });

    return { conflict: false as const, trip, startSource };
}

// ---------- shared core: trip close ----------
export async function closeTripCore(tripId: Types.ObjectId | string, req: RoleBasedRequest, endSource: "manual" | "auto_geofence") {
    const { openingOdometer,
        closingOdometer } = req.body



    // if (await tripTouchedHomeGeofence(tripId, openTrip.schoolId)) {
    //     await discardTripAsHomeRun(tripId);   // <-- same deletion, still happens
    //     return { trip: null, endSource, discarded: "home" as const };
    // }


    const trip = await DailyTripLogModel.findOneAndUpdate(
        { _id: tripId, tripStatus: "ongoing" },
        {
            tripStatus: "completed", tripEndedAt: new Date(), endSource,
            openingOdometer: openingOdometer || null, closingOdometer: closingOdometer || null
        },
        { new: true }
    );
    if (!trip) return null;

    await runTripAnomalyAnalysisClassfication(trip._id);
    await runGeofenceCandidateDetection(tripId); // add this line in both places


    return { trip, endSource };
}


// true if ANY stored ping for this trip falls inside a Home geofence —
// catches the case where live location was turned off before the final
// approach, so the last live ping never matched Home directly
async function tripTouchedHomeGeofence(tripId: Types.ObjectId | string, schoolId: Types.ObjectId | string): Promise<boolean> {
    const homes = await GeoFenceModel.find({ schoolId, type: 'Home', kind: 'point' }).lean();
    if (!homes.length) return false;

    const pings = await LocationLogModel.find({ tripId }).select('lat lng').lean();
    if (!pings.length) return false;

    return homes.some(h => {
        if (!h.location?.coordinates || h.radiusM == null) return false;
        const [homeLng, homeLat] = h.location.coordinates;
        const radiusM = h.radiusM;
        return pings.some(p => haversine(p.lat, p.lng, homeLat, homeLng) <= radiusM);
    });
}

// trip was only the driver's commute home — never a real transport trip
export async function discardTripAsHomeRun(tripId: Types.ObjectId | string) {
    await LocationLogModel.deleteMany({ tripId });
    await DailyTripLogModel.findByIdAndDelete(tripId);
}

// ---------- dedupe guard ----------
async function isDuplicateGeofenceEvent(userId: string) {
    const user = await UserModel.findById(userId).select("lastGeofenceEventAt");
    if (!user) return true;
    if (user.lastGeofenceEventAt && Date.now() - new Date(user.lastGeofenceEventAt).getTime() < DEDUPE_WINDOW_MS) return true;
    await UserModel.findByIdAndUpdate(userId, { lastGeofenceEventAt: new Date() });
    return false;
}

// ---------- MANUAL (unchanged behavior) ----------
export async function startTrip(req: RoleBasedRequest, res: Response) {
    try {
        const { schoolId, busId, enteredBy, academicYear } = req.body;
        const result = await createTripCore(req, { schoolId, busId, enteredBy, academicYear, startSource: "manual" });

        if (result?.trip) {
            await createAuditLog(req, {
                action: "create", module: "dailyTripLog", targetId: result?.trip._id,
                description: `daily trip log started (${result?.trip._id}) · source: "manual"`,
                status: "success",
            });
        }

        if (result.conflict) return res.status(409).json({ message: "This bus already has an ongoing trip", tripId: result.tripId });
        return res.status(201).json({ ok: true, tripId: result.trip._id, message: "daily trip log created successfully, and tripid is returned" });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "Failed to create daily trip log" });
    }
}

export async function endTrip(req: RoleBasedRequest, res: Response) {
    try {
        const trip = await closeTripCore(req.params.tripId, req, "manual");

        if (trip?.trip) {
            await createAuditLog(req, {
                action: "update", module: "dailyTripLog", targetId: trip?.trip._id,
                description: `daily trip log ended (${trip.trip._id}) · source: ${trip.endSource}`,
                status: "success",
            });
        }

        if (!trip) return res.status(404).json({ ok: false, message: "Trip not found" });
        return res.status(200).json({ ok: true, trip });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "Failed to end daily trip log" });
    }
}

// ---------- AUTO (geofence) ----------
export async function autoStartTrip(req: RoleBasedRequest, res: Response) {
    try {
        const userId = req.user?._id!;
        if (await isDuplicateGeofenceEvent(userId)) return res.status(200).json({ ok: false, reason: "duplicate_or_recent_event" });

        const user = await UserModel.findById(userId).select("busId schoolId");
        if (!user?.busId) return res.status(400).json({ message: "Driver has no bus assigned today" });

        const result = await createTripCore(req, {
            schoolId: req.body.schoolId!, busId: req.body.busId as any, enteredBy: req.body.enteredBy, academicYear: req.body.academicYear, startSource: "auto_geofence",
        });
        if (result.conflict) return res.status(200).json({ ok: false, message: "trip is already ongoing", reason: "trip_already_open" });
        return res.status(201).json({ ok: true, tripId: result.trip._id });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "autoStartTrip failed" });
    }
}


// returns distance in meters between two lat/lng points
export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000; // Earth radius in meters
    const toRad = (deg: number) => (deg * Math.PI) / 180;

    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // meters
}

const MIN_VEHICLE_SPEED_KMH = 15; // tune later; single-ping speed is noisy, can require 2 consecutive pings above this later
const REASON_MESSAGES: Record<string, string> = {
    no_bus_assigned: "Driver has no bus assigned today.",
    trip_already_open: "A trip is already running for this driver.",
    no_geofences_configured: "No school/depot/workshop locations are set up yet.",
    inside_known_place: "Driver is still inside a known location.",
    no_prior_place_state: "First reading for this driver — waiting to confirm location.",
    below_vehicle_speed: "Movement looks like walking, not driving.",
    trip_started: "Trip started automatically.",

    //  for auto stop reasons
    no_open_trip: "No trip is currently open for this driver.",
    still_outside: "Driver has not reached a known location yet.",
    trip_too_recent: "Trip started too recently to end automatically.",
    trip_ended: "Trip ended automatically.",

    left_home_not_depot: "Trip not started — leaving home, not depot/school.",
    trip_discarded_home: "Trip discarded — this was the ride home, not a school trip.",
};

export async function autoStartTripV1(req: RoleBasedRequest, res: Response) {
    try {
        const userId = req.user?._id!;
        const { lat, lng, speed } = req.body;

        // const user = await UserModel.findById(userId).select("busId schoolId lastGeoPlaceId");
        // if (!user?.busId)
        //     return res.status(400).json({ ok: false, reason: "no_bus_assigned", message: REASON_MESSAGES.no_bus_assigned });

        // const openTrip = await DailyTripLogModel.findOne({ driverId: userId, tripStatus: "ongoing" });
        // if (openTrip)
        //     return res.status(200).json({ ok: false, reason: "trip_already_open", message: REASON_MESSAGES.trip_already_open });

        // const places = await GeoFenceModel.find({ schoolId: user.schoolId, type: { $in: ["School", "Depot", "Workshop"] } });

        const user = await UserModel.findById(userId).select("busId schoolId lastGeoPlaceId").populate("lastGeoPlaceId", "type");
        if (!user?.busId)
            return res.status(400).json({ ok: false, reason: "no_bus_assigned", message: REASON_MESSAGES.no_bus_assigned });

        const openTrip = await DailyTripLogModel.findOne({ driverId: userId, tripStatus: "ongoing" });
        if (openTrip)
            return res.status(200).json({ ok: false, reason: "trip_already_open", message: REASON_MESSAGES.trip_already_open });

        const places = await GeoFenceModel.find({ schoolId: user.schoolId, type: { $in: ["School", "Depot", "Workshop", "Home"] } });

        if (!places.length)
            return res.status(200).json({ ok: false, reason: "no_geofences_configured", message: REASON_MESSAGES.no_geofences_configured });

        // const insideNow = places.find(p => haversine(lat, lng, p.lat, p.lng) <= p.radiusM);
        const insideNow = places.find(p => {
            if (p.kind !== 'point' || !p.location?.coordinates || p.radiusM == null) return false;
            const [placeLng, placeLat] = p.location?.coordinates;
            return haversine(lat, lng, placeLat, placeLng) <= p.radiusM;
        });

        if (insideNow) {
            if (String(user.lastGeoPlaceId) !== String(insideNow._id)) {
                await UserModel.findByIdAndUpdate(userId, { lastGeoPlaceId: insideNow._id });
            }
            return res.status(200).json({ ok: false, reason: "inside_known_place", message: REASON_MESSAGES.inside_known_place });
        }

        // if (!user.lastGeoPlaceId)
        //     return res.status(200).json({ ok: false, reason: "no_prior_place_state", message: REASON_MESSAGES.no_prior_place_state });

        // const config = await TransportDetectionConfigModel.findOne({ schoolId: user.schoolId });

        if (!user.lastGeoPlaceId)
            return res.status(200).json({ ok: false, reason: "no_prior_place_state", message: REASON_MESSAGES.no_prior_place_state });

        if ((user.lastGeoPlaceId as any)?.type === "Home")
            return res.status(200).json({ ok: false, reason: "left_home_not_depot", message: REASON_MESSAGES.left_home_not_depot });

        const config = await TransportDetectionConfigModel.findOne({ schoolId: user.schoolId });
        const minSpeed = config?.thresholds?.minVehicleSpeedKmh ?? MIN_VEHICLE_SPEED_KMH;

        const speedKmh = speed != null ? speed * 3.6 : null;

        // if (speed == null || speed < minSpeed) 
        if (speedKmh == null || speedKmh < minSpeed) {
            return res.status(200).json({ ok: false, reason: "below_vehicle_speed", message: REASON_MESSAGES.below_vehicle_speed });
        }

        const school = await SchoolModel.findById(user.schoolId).select("currentAcademicYear");

        const result = await createTripCore(req, {
            schoolId: String(user.schoolId!),
            busId: String(user.busId!),
            enteredBy: String(userId),
            academicYear: school?.currentAcademicYear!,
            startSource: "auto_geofence",
        });
        if (result.conflict)
            return res.status(200).json({ ok: false, reason: "trip_already_open", message: REASON_MESSAGES.trip_already_open });

        await UserModel.findByIdAndUpdate(userId, { lastGeoPlaceId: null });
        return res.status(201).json({ ok: true, reason: "trip_started", message: REASON_MESSAGES.trip_started, tripId: result.trip._id });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "autoStartTripV1 failed" });
    }
}


export async function autoEndTrip(req: RoleBasedRequest, res: Response) {
    try {
        const userId = req.user?._id!;
        if (await isDuplicateGeofenceEvent(userId)) return res.status(200).json({ ok: false, reason: "duplicate_or_recent_event" });

        const openTrip = await DailyTripLogModel.findOne({ driverId: userId, tripStatus: "ongoing" });
        if (!openTrip) return res.status(200).json({ ok: false, reason: "no_open_trip" });

        const trip = await closeTripCore(openTrip._id, req, "auto_geofence");
        return res.status(200).json({ ok: true, trip });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "autoEndTrip failed" });
    }
}

const MIN_TRIP_DURATION_MIN = 3; // tune later

export async function autoEndTripV1(req: RoleBasedRequest, res: Response) {
    try {
        const userId = req.user?._id!;
        const { lat, lng } = req.body;

        const user = await UserModel.findById(userId).select("busId schoolId");
        if (!user?.busId)
            return res.status(400).json({ ok: false, reason: "no_bus_assigned", message: REASON_MESSAGES.no_bus_assigned });

        const openTrip = await DailyTripLogModel.findOne({ driverId: userId, tripStatus: "ongoing" });
        if (!openTrip)
            return res.status(200).json({ ok: false, reason: "no_open_trip", message: REASON_MESSAGES.no_open_trip });

        const config = await TransportDetectionConfigModel.findOne({ schoolId: user.schoolId });
        const minDurationMin = config?.thresholds?.minTripDurationMin ?? MIN_TRIP_DURATION_MIN;

        const tripAgeMin = (Date.now() - new Date(openTrip.tripStartedAt).getTime()) / 60000;
        if (tripAgeMin < minDurationMin)
            return res.status(200).json({ ok: false, reason: "trip_too_recent", message: REASON_MESSAGES.trip_too_recent });

        const places = await GeoFenceModel.find({
            schoolId: user.schoolId,
            // type: { $in: ["School", "Depot", "Workshop"] },
            type: { $in: ["School", "Depot", "Workshop", "Home"] },

            kind: "point",
        });
        // if (!places.length)
        //     return res.status(200).json({ ok: false, reason: "no_geofences_configured", message: REASON_MESSAGES.no_geofences_configured });

        // const insideNow = places.find(p => {
        //     if (!p.location?.coordinates || p.radiusM == null) return false;
        //     const [placeLng, placeLat] = p.location.coordinates;
        //     return haversine(lat, lng, placeLat, placeLng) <= p.radiusM;
        // });

        // if (!insideNow)
        //     return res.status(200).json({ ok: false, reason: "still_outside", message: REASON_MESSAGES.still_outside });

        // await UserModel.findByIdAndUpdate(userId, { lastGeoPlaceId: insideNow._id });

        // const trip = await closeTripCore(openTrip._id, req, "auto_geofence");

        const insideNow = places.find(p => {
            if (!p.location?.coordinates || p.radiusM == null) return false;
            const [placeLng, placeLat] = p.location.coordinates;
            return haversine(lat, lng, placeLat, placeLng) <= p.radiusM;
        });

        if (insideNow) {
            await UserModel.findByIdAndUpdate(userId, { lastGeoPlaceId: insideNow._id });
        }


        if (await tripTouchedHomeGeofence(openTrip._id, user.schoolId!)) {
            await discardTripAsHomeRun(openTrip._id);
            return res.status(200).json({ ok: true, reason: "trip_discarded_home", message: REASON_MESSAGES.trip_discarded_home });
        }

        const trip = await closeTripCore(openTrip._id, req, "auto_geofence");

        return res.status(200).json({ ok: true, reason: "trip_ended", message: REASON_MESSAGES.trip_ended, trip });

    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "autoEndTripV1 failed" });
    }
}

export async function updateOdometer(req: RoleBasedRequest, res: Response) {
    try {
        const { openingOdometer, closingOdometer } = req.body;
        const kmRun = closingOdometer - openingOdometer;

        const trip = await DailyTripLogModel.findById(req.params.tripId);
        if (!trip) {
            return res.status(404).json({ ok: false, message: "Trip not found" });
        }

        const diffPercent = trip.trackedKm > 0
            ? Math.abs(kmRun - trip.trackedKm) / trip.trackedKm * 100
            : 0;

        trip.openingOdometer = openingOdometer;
        trip.closingOdometer = closingOdometer;
        trip.kmRun = kmRun;
        trip.kmDiscrepancyFlag = diffPercent > 10;
        await trip.save();

        await createAuditLog(req, {
            action: "update",
            module: "dailyTripLog",
            targetId: trip._id,
            description: `odometer reading added for trip (${trip._id})`,
            status: "success",
        });

        return res.status(200).json({ ok: true, trip });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to update odometer reading",
        });
    }
}





export async function getLiveBusLocation(req: RoleBasedRequest, res: Response) {
    try {
        const { busId } = req.params;

        const trip = await DailyTripLogModel.findOne({ busId, tripStatus: "ongoing" })
            .select("busId schoolId tripStatus lastLocation trackedKm tripStartedAt");

        if (!trip) {
            return res.status(200).json({ ok: true, ongoing: false, message: "Bus trip not started yet" });
        }

        return res.status(200).json({
            ok: true,
            ongoing: true,
            tripId: trip._id,
            busId: trip.busId,
            location: trip.lastLocation || null,
            trackedKm: trip.trackedKm,
            tripStartedAt: trip.tripStartedAt,
        });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "Failed to fetch live location" });
    }
}




export async function getTripLocationHistory(req: RoleBasedRequest, res: Response) {
    try {
        const { tripId, schoolId } = req.params;


        if (!schoolId) {
            return res.status(400).json({
                ok: false,
                message: "schoolId is required",
            });
        }

        if (!tripId) {
            return res.status(400).json({
                ok: false,
                message: "tripId is required",
            });
        }

        const trip = await DailyTripLogModel.findById(tripId);
        if (!trip) {
            return res.status(404).json({ message: "Trip not found" });
        }

        // authorize: same school-scoping pattern you already use in handleLocationPing
        if (trip.schoolId.toString() !== schoolId) {
            return res.status(403).json({ message: "Not authorized for this trip" });
        }

        const route = await LocationLogModel.find({ tripId })
            .sort({ timestamp: 1 })
            .select("lat lng speed timestamp -_id");

        return res.status(200).json({
            ok: true,
            data: {
                tripId,
                busId: trip.busId,
                tripStatus: trip.tripStatus,
                trackedKm: trip.trackedKm,
                route
            }
        });
    } catch (error: any) {
        console.error("getTripLocationHistory failed:", error?.message || error);
        return res.status(500).json({ message: "Failed to fetch location history" });
    }
}