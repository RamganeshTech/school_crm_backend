import type { Response } from "express";
import { Types } from "mongoose";
import type { RoleBasedRequest } from "../../../utils/types.js";
import { DailyTripLogModel } from "../../../models/New_Model/transport_model/dailyTrip.model.js";
import { resolveDateRange, type DateRangeType } from "./trasnportUtils.js";
import { TransportDetectionConfigModel } from "../../../models/New_Model/transport_model/transportDetectionThreshold.model.js";
import { FuelLogModel } from "../../../models/New_Model/transport_model/fuelLog.model.js";
import GeoFenceModel from "../../../models/New_Model/transport_model/geoFence.model.js";
import { LocationLogModel } from "../../../models/New_Model/transport_model/locationLog.model.js";
import { BusModel } from "../../../models/New_Model/transport_model/bus.model.js";

/**
 * KPI 1 of Fleet Intelligence: GPS distance travelled, trips logged, and
 * average km per trip — pulled straight off DailyTripLogModel.trackedKm,
 * no fuel data needed. Fleet km/L and Flags raised are added once Fuel Log
 * aggregation and Classifications exist.
 */
export async function getFleetKpis(req: RoleBasedRequest, res: Response) {
    try {
        const schoolId = req.query.schoolId as string;
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ ok: false, message: "Valid schoolId is required." });
        }

        const rangeType = (req.query.rangeType as DateRangeType) || "month";
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        const [agg] = await DailyTripLogModel.aggregate([
            {
                $match: {
                    schoolId: new Types.ObjectId(schoolId),
                    date: { $gte: startDate, $lte: endDate },
                },
            },
            {
                $group: {
                    _id: null,
                    totalGpsKm: { $sum: "$trackedKm" },
                    tripsLogged: { $sum: 1 },
                },
            },
        ]);

        const totalGpsKm = agg?.totalGpsKm ?? 0;
        const tripsLogged = agg?.tripsLogged ?? 0;
        const avgKmPerTrip = tripsLogged > 0 ? Number((totalGpsKm / tripsLogged).toFixed(1)) : 0;

        return res.status(200).json({
            ok: true,
            rangeType,
            startDate,
            endDate,
            data: {
                totalGpsKm: Number(totalGpsKm.toFixed(1)),
                tripsLogged,
                avgKmPerTrip,
            },
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to compute fleet KPIs",
        });
    }
}

/**
 * KPI 2 of Fleet Intelligence: where a trip actually has a manually entered
 * kmRun (office reconciliation, legacy entries — never set by endTrip), compare
 * it against the GPS trackedKm and flag anything past odometerGpsGapPct from
 * this school's TransportDetectionConfig. Trips with kmRun still null (the
 * normal GPS-only flow) are excluded, not flagged.
 */
export async function getKmDiscrepancyReport(req: RoleBasedRequest, res: Response) {
    try {
        const schoolId = req.query.schoolId as string;
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ ok: false, message: "Valid schoolId is required." });
        }

        const rangeType = (req.query.rangeType as DateRangeType) || "month";
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        const config = await TransportDetectionConfigModel.getOrCreateForSchool(schoolId);
        const gapPct = config.thresholds.odometerGpsGapPct;

        const trips = await DailyTripLogModel.find({
            schoolId: new Types.ObjectId(schoolId),
            date: { $gte: startDate, $lte: endDate },
            kmRun: { $ne: null },
            trackedKm: { $gt: 0 },
        })
            .populate("busId", "busNumber registrationNo")
            .lean();

        const data = trips.map((t) => {
            const kmRun = t.kmRun ?? 0;
            const trackedKm = t.trackedKm ?? 0;
            const gapKm = Math.abs(kmRun - trackedKm);
            const base = Math.max(trackedKm, 1); // avoid divide-by-zero on very short trips
            const gapPctActual = Number(((gapKm / base) * 100).toFixed(1));

            return {
                tripId: t._id,
                busId: t.busId,
                date: t.date,
                kmRun,
                trackedKm,
                gapKm: Number(gapKm.toFixed(1)),
                gapPct: gapPctActual,
                flagged: gapPctActual > gapPct,
            };
        });

        return res.status(200).json({
            ok: true,
            rangeType,
            startDate,
            endDate,
            thresholdPct: gapPct,
            flaggedCount: data.filter((r) => r.flagged).length,
            data,
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to compute km discrepancy report",
        });
    }
}


/**
 * KPI 2b of Fleet Intelligence: a simplified odometer-vs-GPS summary for the
 * dashboard chart — just the two totals (manually entered km vs GPS-tracked
 * km) across the range, no per-trip breakdown. getKmDiscrepancyReport above
 * stays as-is for the detailed/flagged trip list; this is the lightweight
 * version for a "these two numbers side by side" UI.
 */
export async function getKmComparisonSummary(req: RoleBasedRequest, res: Response) {
    try {
        const schoolId = req.query.schoolId as string;
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ ok: false, message: "Valid schoolId is required." });
        }

        const rangeType = (req.query.rangeType as DateRangeType) || "month";
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        const [agg] = await DailyTripLogModel.aggregate([
            {
                $match: {
                    schoolId: new Types.ObjectId(schoolId),
                    date: { $gte: startDate, $lte: endDate },
                    kmRun: { $ne: null },
                },
            },
            {
                $group: {
                    _id: null,
                    totalKmRun: { $sum: "$kmRun" },
                    totalTrackedKm: { $sum: "$trackedKm" },
                    tripsCompared: { $sum: 1 },
                },
            },
        ]);

        const totalKmRun = Number((agg?.totalKmRun ?? 0).toFixed(1));
        const totalTrackedKm = Number((agg?.totalTrackedKm ?? 0).toFixed(1));
        const tripsCompared = agg?.tripsCompared ?? 0;

        return res.status(200).json({
            ok: true,
            rangeType,
            startDate,
            endDate,
            data: {
                totalKmRun,
                totalTrackedKm,
                tripsCompared,
            },
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to compute km comparison summary",
        });
    }
}




interface FillWindow {
    litres: number;
    odometerKm: number | null;
    gpsKm: number;
}

/**
 * KPI 3 of Fleet Intelligence: the Watchlist. Per bus (with the driver names
 * who drove it in range), compares two independently-computed mileage figures:
 *
 *   kmplGps      = GPS trackedKm between two fuel fills ÷ litres at the later fill
 *   kmplOdometer = (closing odometerReading - opening odometerReading) ÷ litres
 *
 * A bus/driver pair genuinely running fewer km than the GPS says (or more than
 * the GPS says) shows up as a gap between these two numbers — that's the
 * actual signal, not either number alone.
 *
 * NOT computed here (left as explicit placeholders, not guessed at):
 *   - adherencePct: needs a ping-vs-route-corridor overlap pipeline that
 *     doesn't exist yet. Returned as null rather than a fabricated figure.
 *   - openFlags: depends on Classifications, built after this.
 *   - risk: provisional — built only from the mileage gap for now. Replace
 *     with the real misuse score once Classifications exists.
 */

export async function getFleetWatchlist(req: RoleBasedRequest, res: Response) {
    try {
        const schoolId = req.query.schoolId as string;
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ ok: false, message: "Valid schoolId is required." });
        }

        const rangeType = (req.query.rangeType as DateRangeType) || "month";
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        const config = await TransportDetectionConfigModel.getOrCreateForSchool(schoolId);
        const deviationPct = config.thresholds.fuelEfficiencyDeviationPct;

        // Populate loosens the strict ObjectId typing on busId/enteredBy at
        // runtime — cast to any[] rather than fighting the interface here.
        const trips = (await DailyTripLogModel.find({
            schoolId: new Types.ObjectId(schoolId),
            date: { $gte: startDate, $lte: endDate },
        })
            .populate("busId", "busNumber registrationNo _id")
            .populate("driverId", "userName _id")
            .lean()) as any[];

        if (trips.length === 0) {
            return res.status(200).json({ ok: true, rangeType, startDate, endDate, data: [] });
        }

        const busIds = [...new Set(trips.map((t) => t.busId?._id?.toString()).filter(Boolean))] as string[];

        // Fuel logs sorted oldest-first per bus so we can walk fill-to-fill windows.
        const fuelLogs = (await FuelLogModel.find({
            schoolId: new Types.ObjectId(schoolId),
            busId: { $in: busIds.map((id) => new Types.ObjectId(id)) },
            date: { $gte: startDate, $lte: endDate },
        })
            .sort({ busId: 1, date: 1 })
            .lean()) as any[];

        const fuelLogsByBus = new Map<string, any[]>();
        for (const log of fuelLogs) {
            const key = log.busId.toString();
            if (!fuelLogsByBus.has(key)) fuelLogsByBus.set(key, []);
            fuelLogsByBus.get(key)!.push(log);
        }

        const tripsByBus = new Map<string, any[]>();
        for (const t of trips) {
            const key = t.busId?._id?.toString();
            if (!key) continue;
            if (!tripsByBus.has(key)) tripsByBus.set(key, []);
            tripsByBus.get(key)!.push(t);
        }

        const watchlist = busIds.map((busId) => {
            const busTrips = tripsByBus.get(busId) || [];
            const busFuelLogs = fuelLogsByBus.get(busId) || [];

            // const driverNames = [...new Set(busTrips.map((t) => t.enteredBy?.name).filter(Boolean))];
            const driverNames = [...new Set(busTrips.map((t) => t.driverId?.userName).filter(Boolean))];

            const windows: FillWindow[] = [];
            for (let i = 1; i < busFuelLogs.length; i++) {
                const prev = busFuelLogs[i - 1];
                const curr = busFuelLogs[i];

                const litres = curr.fuelQuantity;
                if (!litres || litres <= 0) continue;

                const odometerKm =
                    prev.odometerReading != null && curr.odometerReading != null
                        ? curr.odometerReading - prev.odometerReading
                        : null;

                const gpsKm = busTrips
                    .filter((t) => t.date > prev.date && t.date <= curr.date)
                    .reduce((sum, t) => sum + (t.trackedKm || 0), 0);

                windows.push({ litres, odometerKm, gpsKm });
            }

            // Needs at least 2 fuel logs in range to form one fill-to-fill
            // window — a bus with 0 or 1 fill this range gets null mileage
            // rather than a misleading number built from a single reading.
            const gpsWindows = windows.filter((w) => w.gpsKm > 0);
            const odoWindows = windows.filter((w) => w.odometerKm != null && w.odometerKm > 0);

            const kmplGps = gpsWindows.length
                ? Number((gpsWindows.reduce((s, w) => s + w.gpsKm / w.litres, 0) / gpsWindows.length).toFixed(1))
                : null;

            const kmplOdometer = odoWindows.length
                ? Number(
                    (odoWindows.reduce((s, w) => s + (w.odometerKm as number) / w.litres, 0) / odoWindows.length).toFixed(1)
                )
                : null;

            let gapPct: number | null = null;
            let flagged = false;
            if (kmplGps != null && kmplOdometer != null && kmplOdometer > 0) {
                gapPct = Number(((Math.abs(kmplGps - kmplOdometer) / kmplOdometer) * 100).toFixed(1));
                flagged = gapPct > deviationPct;
            }

            // Provisional risk: purely the mileage gap, scaled. Swap for the
            // real misuse score once Classifications produces one per bus.
            const risk = gapPct != null ? Math.min(100, Math.round(gapPct * 3)) : 0;

            return {
                busId,
                busNumber: busTrips[0]?.busId?.busNumber ?? null,
                registrationNo: busTrips[0]?.busId?.registrationNo ?? null,
                driverNames: driverNames.join(" / ") || "—",
                trips: busTrips.length,
                kmplGps,
                kmplOdometer,
                gapPct,
                flagged,
                adherencePct: null, // not computed — see note above
                risk,
                openFlags: 0, // placeholder until Classifications exists
            };
        });

        watchlist.sort((a, b) => b.risk - a.risk);

        return res.status(200).json({
            ok: true,
            rangeType,
            startDate,
            endDate,
            deviationThresholdPct: deviationPct,
            data: watchlist,
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to compute fleet watchlist",
        });
    }
}




function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

// Shortest distance (metres) from point P to the segment A-B.
// Flat-plane approximation (projects lat/lng to a local metre grid first) —
// accurate enough for route-corridor widths of a few hundred metres at most.
function pointToSegmentMeters(
    pLat: number, pLng: number,
    aLat: number, aLng: number,
    bLat: number, bLng: number
): number {
    const latRef = (aLat + bLat) / 2;
    const mPerDegLat = 111320;
    const mPerDegLng = 111320 * Math.cos((latRef * Math.PI) / 180);

    const toXY = (lat: number, lng: number): [number, number] => [(lng - aLng) * mPerDegLng, (lat - aLat) * mPerDegLat];

    const [px, py] = toXY(pLat, pLng);
    const [bx, by] = toXY(bLat, bLng);

    const segLenSq = bx * bx + by * by;
    if (segLenSq === 0) return haversineMeters(pLat, pLng, aLat, aLng);

    let t = (px * bx + py * by) / segLenSq;
    t = Math.max(0, Math.min(1, t));

    const projX = bx * t;
    const projY = by * t;
    return Math.hypot(px - projX, py - projY);
}
// NOTE: GeofenceModel.ts already has an identical private haversineMeters() used by
// findContaining(). Worth pulling both into a shared geo util instead of two copies
// that can drift apart if one gets tuned later.

export async function getFleetWatchlistV1(req: RoleBasedRequest, res: Response) {
    try {
        const schoolId = req.query.schoolId as string;
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ ok: false, message: "Valid schoolId is required." });
        }

        const rangeType = (req.query.rangeType as DateRangeType) || "month";
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        const config = await TransportDetectionConfigModel.getOrCreateForSchool(schoolId);
        const deviationPct = config.thresholds.fuelEfficiencyDeviationPct;

        // Suppose the school has configured:
        // fuelEfficiencyDeviationPct: 20
        // This means a fuel efficiency difference greater than 20% will be flagged.

        const trips = (await DailyTripLogModel.find({
            schoolId: new Types.ObjectId(schoolId),
            date: { $gte: startDate, $lte: endDate },
        })
            .populate("busId", "busNumber registrationNo _id")
            .populate("driverId", "userName _id")
            .lean()) as any[];

        if (trips.length === 0) {
            return res.status(200).json({ ok: true, rangeType, startDate, endDate, totalTrips: 0, data: [] });
        }

        const busIds = [...new Set(trips.map((t) => t.busId?._id?.toString()).filter(Boolean))] as string[];

        const fuelLogs = (await FuelLogModel.find({
            schoolId: new Types.ObjectId(schoolId),
            busId: { $in: busIds.map((id) => new Types.ObjectId(id)) },
            date: { $gte: startDate, $lte: endDate },
        })
            .sort({ busId: 1, date: 1 })
            .lean()) as any[];

        const fuelLogsByBus = new Map<string, any[]>();
        for (const log of fuelLogs) {
            const key = log.busId.toString();
            if (!fuelLogsByBus.has(key)) fuelLogsByBus.set(key, []);
            fuelLogsByBus.get(key)!.push(log);
        }

        const tripsByBus = new Map<string, any[]>();
        // tripId -> {busId, driverId}, so pings (which only carry tripId/busId) can be
        // attributed to the driver who was actually driving that trip
        const tripMeta = new Map<string, { busId: string; driverId: string | null }>();
        for (const t of trips) {
            const busKey = t.busId?._id?.toString();
            if (!busKey) continue;
            if (!tripsByBus.has(busKey)) tripsByBus.set(busKey, []);
            tripsByBus.get(busKey)!.push(t);
            tripMeta.set(t._id.toString(), { busId: busKey, driverId: t.driverId?._id?.toString() ?? null });
        }

        /* ---------- adherence ---------- */
        // Load this school's geofences ONCE, then test every ping in memory — calling
        // GeoFenceModel.findContaining() per ping would be one DB round-trip per ping
        // (thousands per trip at a 15s interval), which doesn't scale.
        // const geofences = (await GeoFenceModel.find({
        //     schoolId: new Types.ObjectId(schoolId),
        //     isActive: true,
        // })
        //     .select("location radiusM")
        //     .lean()) as any[];

        const geofences = (await GeoFenceModel.find({
            schoolId: new Types.ObjectId(schoolId),
            isActive: true,
        })
            .select("kind location radiusM routePath corridorWidthM")
            .lean()) as any[];

        const pointGeofences = geofences.filter((g) => g.kind !== "corridor");
        const corridorGeofences = geofences.filter((g) => g.kind === "corridor");

        // function isInsideAnyGeofence(lat: number, lng: number): boolean {
        //     for (const g of geofences) {
        //         const [gLng, gLat] = g.location.coordinates; // stored as [lng, lat]
        //         if (haversineMeters(lat, lng, gLat, gLng) <= g.radiusM) return true;
        //     }
        //     return false;
        // }

        function isInsideAnyGeofence(lat: number, lng: number): boolean {
            for (const g of pointGeofences) {
                if (!g.location || g.radiusM == null) continue;
                const [gLng, gLat] = g.location.coordinates; // stored as [lng, lat]
                if (haversineMeters(lat, lng, gLat, gLng) <= g.radiusM) return true;
            }

            for (const c of corridorGeofences) {
                if (!c.routePath?.coordinates || c.corridorWidthM == null) continue;
                const pts = c.routePath.coordinates; // [[lng,lat], [lng,lat], ...]
                for (let i = 1; i < pts.length; i++) {
                    const [aLng, aLat] = pts[i - 1];
                    const [bLng, bLat] = pts[i];
                    const dist = pointToSegmentMeters(lat, lng, aLat, aLng, bLat, bLng);
                    if (dist <= c.corridorWidthM) return true;
                }
            }

            return false;
        }

        // Caution: this pulls every ping for every trip in range into memory in one
        // shot. Fine for a week view; for a "month" range on an active fleet this can
        // be a large result set. If that becomes a real problem, the fix is to persist
        // adherencePct on the trip document when the trip closes (classifySegments job,
        // per the spec) instead of recomputing from raw pings on every watchlist read.
        const tripIds = trips.map((t) => t._id);
        const pings = (await LocationLogModel.find({ tripId: { $in: tripIds }, usedForDistance: true })
            .select("tripId lat lng")
            .lean()) as any[];

        const adherenceAgg = new Map<string, { inside: number; total: number }>();
        for (const p of pings) {
            const meta = tripMeta.get(p.tripId.toString());
            if (!meta || !meta.driverId) continue;
            const key = `${meta.busId}:${meta.driverId}`;
            const agg = adherenceAgg.get(key) || { inside: 0, total: 0 };
            agg.total += 1;
            if (isInsideAnyGeofence(p.lat, p.lng)) agg.inside += 1;
            adherenceAgg.set(key, agg);
        }

        /* ---------- fuel (unchanged from before, per bus+driver) ---------- */
        type Row = {
            busId: string; busNumber: string | null; registrationNo: string | null;
            driverId: string; driverName: string;
            trips: number; gpsKmSum: number; litresSum: number;
            kmplOdometerBus: number | null; gapPctBus: number | null; flaggedBus: boolean;
        };
        const pairRows = new Map<string, Row>();

        for (const busId of busIds) {
            const busTrips = tripsByBus.get(busId) || [];
            const busFuelLogs = fuelLogsByBus.get(busId) || [];
            const busLabel = busTrips[0]?.busId;

            const windows: (FillWindow & { gpsKm: number })[] = [];
            for (let i = 1; i < busFuelLogs.length; i++) {
                const prev = busFuelLogs[i - 1];
                const curr = busFuelLogs[i];
                const litres = curr.fuelQuantity;
                if (!litres || litres <= 0) continue;

                const odometerKm =
                    prev.odometerReading != null && curr.odometerReading != null
                        ? curr.odometerReading - prev.odometerReading
                        : null;

                const windowTrips = busTrips.filter((t) => t.date > prev.date && t.date <= curr.date);
                const gpsKm = windowTrips.reduce((sum, t) => sum + (t.trackedKm || 0), 0);
                windows.push({ litres, odometerKm, gpsKm });

                if (gpsKm <= 0) continue;

                const byDriver = new Map<string, { name: string; km: number }>();
                for (const t of windowTrips) {
                    const dId = t.driverId?._id?.toString();
                    if (!dId) continue;
                    const entry = byDriver.get(dId) || { name: t.driverId?.userName ?? "—", km: 0 };
                    entry.km += t.trackedKm || 0;
                    byDriver.set(dId, entry);
                }
                for (const [driverId, d] of byDriver) {
                    const key = `${busId}:${driverId}`;
                    const row = pairRows.get(key) || {
                        busId, busNumber: busLabel?.busNumber ?? null, registrationNo: busLabel?.registrationNo ?? null,
                        driverId, driverName: d.name,
                        trips: 0, gpsKmSum: 0, litresSum: 0,
                        kmplOdometerBus: null, gapPctBus: null, flaggedBus: false,
                    };
                    row.gpsKmSum += d.km;
                    row.litresSum += litres * (d.km / gpsKm);
                    pairRows.set(key, row);
                }
            }

            const countsByDriver = new Map<string, number>();
            for (const t of busTrips) {
                const dId = t.driverId?._id?.toString();
                if (!dId) continue;
                countsByDriver.set(dId, (countsByDriver.get(dId) || 0) + 1);
            }
            for (const [driverId, count] of countsByDriver) {
                const key = `${busId}:${driverId}`;
                const row = pairRows.get(key);
                if (row) { row.trips = count; continue; }
                const t = busTrips.find((x) => x.driverId?._id?.toString() === driverId);
                pairRows.set(key, {
                    busId, busNumber: busLabel?.busNumber ?? null, registrationNo: busLabel?.registrationNo ?? null,
                    driverId, driverName: t?.driverId?.userName ?? "—",
                    trips: count, gpsKmSum: 0, litresSum: 0,
                    kmplOdometerBus: null, gapPctBus: null, flaggedBus: false,
                });
            }

            const odoWindows = windows.filter((w) => w.odometerKm != null && w.odometerKm > 0);
            const gpsWindows = windows.filter((w) => w.gpsKm > 0);
            const kmplGpsBus = gpsWindows.length
                ? gpsWindows.reduce((s, w) => s + w.gpsKm / w.litres, 0) / gpsWindows.length
                : null;
            const kmplOdometerBus = odoWindows.length
                ? Number((odoWindows.reduce((s, w) => s + (w.odometerKm as number) / w.litres, 0) / odoWindows.length).toFixed(1))
                : null;
            let gapPctBus: number | null = null;
            let flaggedBus = false;
            if (kmplGpsBus != null && kmplOdometerBus != null && kmplOdometerBus > 0) {
                gapPctBus = Number(((Math.abs(kmplGpsBus - kmplOdometerBus) / kmplOdometerBus) * 100).toFixed(1));
                flaggedBus = gapPctBus > deviationPct;
            }
            for (const row of pairRows.values()) {
                if (row.busId !== busId) continue;
                row.kmplOdometerBus = kmplOdometerBus;
                row.gapPctBus = gapPctBus;
                row.flaggedBus = flaggedBus;
            }
        }

        /* ---------- combine into risk ---------- */
        const ADHERENCE_FLAG_BELOW = 85; // % — move to TransportDetectionConfig.thresholds once it has a slot for this

        const watchlist = [...pairRows.values()].map((row) => {
            const key = `${row.busId}:${row.driverId}`;
            const adh = adherenceAgg.get(key);
            const adherencePct = adh && adh.total > 0 ? Number(((adh.inside / adh.total) * 100).toFixed(1)) : null;

            const openFlags = 0; // still a placeholder — see note below the code

            const fuelBad = row.gapPctBus != null && row.gapPctBus > deviationPct;
            const adherenceBad = adherencePct != null && adherencePct < ADHERENCE_FLAG_BELOW;

            // Provisional weights — not from config yet. Fuel and adherence each
            // contribute on their own, but a compound bonus kicks in only when BOTH
            // are bad at once, per your call: one bad signal alone isn't the same
            // risk as two bad signals together.
            const fuelScore = row.gapPctBus != null ? Math.min(50, row.gapPctBus) : 0;
            const adherenceScore = adherencePct != null ? Math.min(50, 100 - adherencePct) : 0;
            const flagsScore = Math.min(20, openFlags * 10);
            let risk = Math.round(fuelScore * 0.5 + adherenceScore * 0.4 + flagsScore);
            if (fuelBad && adherenceBad) risk += 15;
            risk = Math.max(0, Math.min(100, risk));

            return {
                busId: row.busId,
                busNumber: row.busNumber,
                registrationNo: row.registrationNo,
                driverId: row.driverId,
                driverName: row.driverName,
                trips: row.trips,
                gpsKm: Number(row.gpsKmSum.toFixed(1)),
                kmplGps: row.litresSum > 0 ? Number((row.gpsKmSum / row.litresSum).toFixed(1)) : null,
                kmplOdometerBus: row.kmplOdometerBus,
                gapPctBus: row.gapPctBus,
                flaggedBus: row.flaggedBus,
                adherencePct,
                openFlags,
                risk,
            };
        });

        watchlist.sort((a, b) => b.risk - a.risk || b.gpsKm - a.gpsKm);

        return res.status(200).json({
            ok: true, rangeType, startDate, endDate,
            deviationThresholdPct: deviationPct,
            totalTrips: trips.length,
            data: watchlist,
        });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "Failed to compute fleet watchlist (v1)" });
    }
}




export async function getFuelEfficiency(req: RoleBasedRequest, res: Response) {
    try {
        const schoolId = req.query.schoolId as string;
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ ok: false, message: "Valid schoolId is required." });
        }

        const rangeType = (req.query.rangeType as DateRangeType) || "month";
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        const config = await TransportDetectionConfigModel.getOrCreateForSchool(schoolId);
        const deviationPct = config.thresholds.fuelEfficiencyDeviationPct;

        const busesWithFuel = await FuelLogModel.distinct("busId", {
            schoolId: new Types.ObjectId(schoolId),
            date: { $gte: startDate, $lte: endDate },
        });
        if (busesWithFuel.length === 0) {
            return res.status(200).json({ ok: true, rangeType, startDate, endDate, data: [] });
        }

        // In-range fuel logs
        const fuelLogs = await FuelLogModel.find({
            schoolId: new Types.ObjectId(schoolId),
            busId: { $in: busesWithFuel },
            date: { $gte: startDate, $lte: endDate },
        }).sort({ busId: 1, date: 1 }).lean();

        // Bootstrap: latest fill BEFORE range, per bus — needed to complete the
        // first fill-to-fill window. Without it, the first window of the range
        // is silently dropped (no "prev" to pair with).
        const priorFills = await FuelLogModel.aggregate([
            { $match: { schoolId: new Types.ObjectId(schoolId), busId: { $in: busesWithFuel }, date: { $lt: startDate } } },
            { $sort: { busId: 1, date: -1 } },
            { $group: { _id: "$busId", doc: { $first: "$$ROOT" } } },
        ]);
        const priorByBus = new Map(priorFills.map((p: any) => [p._id.toString(), p.doc]));

        const fuelLogsByBus = new Map<string, any[]>();
        for (const log of fuelLogs) {
            const key = log.busId.toString();
            if (!fuelLogsByBus.has(key)) {
                fuelLogsByBus.set(key, []);
                const prior = priorByBus.get(key);
                if (prior) fuelLogsByBus.get(key)!.push(prior);
            }
            fuelLogsByBus.get(key)!.push(log);
        }

        const busIds = busesWithFuel.map((id: any) => id.toString());
        const trips = await DailyTripLogModel.find({
            schoolId: new Types.ObjectId(schoolId),
            busId: { $in: busIds.map((id) => new Types.ObjectId(id)) },
            date: { $gte: startDate, $lte: endDate }, // trips clamped to range even if the fuel window starts earlier
        }).populate("busId", "busNumber registrationNo _id").lean();

        const tripsByBus = new Map<string, any[]>();
        for (const t of trips) {
            const key = (t.busId as any)?._id?.toString();
            if (!key) continue;
            if (!tripsByBus.has(key)) tripsByBus.set(key, []);
            tripsByBus.get(key)!.push(t);
        }

        const data = busIds.map((busId) => {
            const logs = fuelLogsByBus.get(busId) || [];
            const busTrips = tripsByBus.get(busId) || [];
            const busLabel = busTrips[0]?.busId as any;

            const windows: { litres: number; gpsKm: number; odometerKm: number | null }[] = [];
            for (let i = 1; i < logs.length; i++) {
                const prev = logs[i - 1];
                const curr = logs[i];
                const litres = curr.fuelQuantity;
                if (!litres || litres <= 0) continue;

                const gpsKm = busTrips
                    .filter((t) => t.date > prev.date && t.date <= curr.date)
                    .reduce((s, t) => s + (t.trackedKm || 0), 0);

                const odometerKm =
                    prev.odometerReading != null && curr.odometerReading != null
                        ? curr.odometerReading - prev.odometerReading
                        : null;

                windows.push({ litres, gpsKm, odometerKm });
            }

            const gpsWindows = windows.filter((w) => w.gpsKm > 0);
            const odoWindows = windows.filter((w) => w.odometerKm != null && w.odometerKm > 0);

            const kmplGps = gpsWindows.length
                ? Number((gpsWindows.reduce((s, w) => s + w.gpsKm / w.litres, 0) / gpsWindows.length).toFixed(1))
                : null;
            const kmplOdometer = odoWindows.length
                ? Number((odoWindows.reduce((s, w) => s + (w.odometerKm as number) / w.litres, 0) / odoWindows.length).toFixed(1))
                : null;

            let gapPct: number | null = null;
            let flagged = false;
            if (kmplGps != null && kmplOdometer != null && kmplOdometer > 0) {
                gapPct = Number(((Math.abs(kmplGps - kmplOdometer) / kmplOdometer) * 100).toFixed(1));
                flagged = gapPct > deviationPct;
            }

            return {
                busId,
                busNumber: busLabel?.busNumber ?? null,
                registrationNo: busLabel?.registrationNo ?? null,
                windowsFormed: windows.length, // 0 = only 1 fuel log in range (and no prior fill found) — expected, not a bug
                kmplGps,
                kmplOdometer,
                gapPct,
                flagged,
            };
        });

        return res.status(200).json({ ok: true, rangeType, startDate, endDate, deviationThresholdPct: deviationPct, data });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error?.message || "Failed to compute fuel efficiency" });
    }
}


/**
 * Fleet Intelligence: Bus-wise travel ranking.
 * For EVERY bus in the school (not just the ones with trips in range),
 * returns GPS trackedKm and manually-entered odometer km (kmRun) for the
 * selected range, so the frontend can draw one horizontal bar chart with
 * two bars per bus — buses with zero trips in range still appear with 0s,
 * sorted so the most-travelled bus (by GPS km) is first.
 */
export async function getBusTravelRanking(req: RoleBasedRequest, res: Response) {
    try {
        const schoolId = req.query.schoolId as string;
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ ok: false, message: "Valid schoolId is required." });
        }

        const rangeType = (req.query.rangeType as DateRangeType) || "month";
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        // ---- 1. Every bus in the school (so a bus with zero trips still shows up) ----
        const allBuses = await BusModel.find({ schoolId: new Types.ObjectId(schoolId) })
            .select("busNumber registrationNo")
            .lean();

        if (allBuses.length === 0) {
            return res.status(200).json({ ok: true, rangeType, startDate, endDate, data: [] });
        }

        // ---- 2. Aggregate trip data for the range, grouped by bus ----
        const agg = await DailyTripLogModel.aggregate([
            {
                $match: {
                    schoolId: new Types.ObjectId(schoolId),
                    date: { $gte: startDate, $lte: endDate },
                },
            },
            {
                $group: {
                    _id: "$busId",
                    totalTrackedKm: { $sum: { $ifNull: ["$trackedKm", 0] } },
                    totalOdometerKm: {
                        $sum: {
                            $cond: [{ $ne: ["$kmRun", null] }, "$kmRun", 0],
                        },
                    },
                    tripsLogged: { $sum: 1 },
                    tripsWithOdometer: {
                        $sum: { $cond: [{ $ne: ["$kmRun", null] }, 1, 0] },
                    },
                },
            },
        ]);

        const aggByBus = new Map(agg.map((a) => [a._id.toString(), a]));

        // ---- 3. Merge: every bus appears, missing ones default to 0 ----
        const data = allBuses.map((bus) => {
            const busIdStr = (bus._id as Types.ObjectId).toString();
            const a = aggByBus.get(busIdStr);

            return {
                busId: busIdStr,
                busNumber: bus.busNumber ?? null,
                registrationNo: bus.registrationNo ?? null,
                totalTrackedKm: Number((a?.totalTrackedKm ?? 0).toFixed(1)),
                totalOdometerKm: Number((a?.totalOdometerKm ?? 0).toFixed(1)),
                tripsLogged: a?.tripsLogged ?? 0,
                tripsWithOdometer: a?.tripsWithOdometer ?? 0,
            };
        });

        // Most-travelled (by GPS km) first, so the chart reads top-to-bottom
        data.sort((x, y) => y.totalTrackedKm - x.totalTrackedKm);

        return res.status(200).json({
            ok: true,
            rangeType,
            startDate,
            endDate,
            totalBuses: data.length,
            data,
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to compute bus travel ranking",
        });
    }
}