import type { Response } from "express";
import type { RoleBasedRequest } from "../../../utils/types.js";
import { DailyTripLogModel } from "../../../models/New_Model/transport_model/dailyTrip.model.js";
import { createAuditLog } from "../audit_controllers/audit.controllers.js";
import { LocationLogModel } from "../../../models/New_Model/transport_model/locationLog.model.js";
import { getIO } from "../../../config/socket.js";
import { TransportDetectionConfigModel } from "../../../models/New_Model/transport_model/transportDetection.model.js";

export async function startTrip(req: RoleBasedRequest, res: Response) {
    try {
        const { schoolId, busId, enteredBy, academicYear } = req.body;

        // optional: block a second open trip for the same bus
        const existing = await DailyTripLogModel.findOne({ busId, tripStatus: "ongoing" });
        if (existing) {
            return res.status(409).json({ message: "This bus already has an ongoing trip", tripId: existing._id });
        }

        const trip = await DailyTripLogModel.create({
            schoolId,
            busId,
            enteredBy,
            driverId: enteredBy,
            academicYear,
            date: new Date(),
            notes:"created by the driver",
            tripStatus: "ongoing",
            tripStartedAt: new Date(),
            trackedKm: 0,
        });

        await createAuditLog(req, {
            action: "create",
            module: "dailyTripLog",
            targetId: trip._id,
            description: `daily trip log created by location tracking (${trip._id})`,
            status: "success",
        });

        return res.status(201).json({ ok:true, tripId: trip._id, message: "daily trip log created successfully, and tripid is returned" });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to create daily trip log",
        });

    }
}

const MIN_ACCURACY_METERS = 50;
const MIN_MOVE_METERS = 15;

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
        } else if (trip.lastTrackedPoint) {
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

export async function endTrip(req: RoleBasedRequest, res: Response) {
    try {
        const trip = await DailyTripLogModel.findOneAndUpdate(
            { _id: req.params.tripId, tripStatus: "ongoing" },
            { tripStatus: "completed", tripEndedAt: new Date() },
            { new: true }
        );

        if (!trip) {
            return res.status(404).json({ ok: false, message: "Trip not found" });
        }

        await createAuditLog(req, {
            action: "update",
            module: "dailyTripLog",
            targetId: trip._id,
            description: `daily trip log ended (${trip._id})`,
            status: "success",
        });

        return res.status(200).json({ ok: true, trip });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to end daily trip log",
        });
    }
}

// export async function endTrip(req: RoleBasedRequest, res: Response) {
//     try {
//         const trip = await DailyTripLogModel.findById(req.params.tripId);

//         if (!trip) {
//             return res.status(404).json({ ok: false, message: "Trip not found" });
//         }

//         if (trip.tripStatus !== "ongoing") {
//             return res.status(409).json({ ok: false, message: "Trip is already completed" });
//         }

//         trip.tripStatus = "completed";
//         trip.tripEndedAt = new Date();
//         trip.trackedKm = Number((trip.trackedKm || 0).toFixed(2));

//         // Only runs if an odometer reading was actually entered — most trips
//         // are GPS-only per the driver-tracker flow, so this stays null for them.
//         if (trip.openingOdometer != null && trip.closingOdometer != null) {
//             trip.kmRun = trip.closingOdometer - trip.openingOdometer;

//             const detectionConfig = await TransportDetectionConfigModel.getOrCreateForSchool(
//                 trip.schoolId.toString()
//             );
//             const gapPct = detectionConfig.thresholds.odometerGpsGapPct;

//             const gap = Math.abs(trip.kmRun - trip.trackedKm);
//             const base = Math.max(trip.trackedKm, 1); // avoid divide-by-zero on very short trips
//             trip.kmDiscrepancyFlag = (gap / base) * 100 > gapPct;
//         }

//         await trip.save();

//         await createAuditLog(req, {
//             action: "update",
//             module: "dailyTripLog",
//             targetId: trip._id,
//             description: `daily trip log ended (${trip._id})`,
//             status: "success",
//         });

//         return res.status(200).json({ ok: true, trip });
//     } catch (error: any) {
//         return res.status(500).json({
//             ok: false,
//             message: error?.message || "Failed to end daily trip log",
//         });
//     }
// }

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
            ok:true,
            data:{tripId,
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