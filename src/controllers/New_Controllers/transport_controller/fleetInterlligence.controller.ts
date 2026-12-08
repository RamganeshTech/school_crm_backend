import type { Response } from "express";
import { Types } from "mongoose";
import type { RoleBasedRequest } from "../../../utils/types.js";
import { DailyTripLogModel } from "../../../models/New_Model/transport_model/dailyTrip.model.js";
import { resolveDateRange, type DateRangeType } from "./trasnportUtils.js";
import { TransportDetectionConfigModel } from "../../../models/New_Model/transport_model/transportDetection.model.js";
import { FuelLogModel } from "../../../models/New_Model/transport_model/fuelLog.model.js";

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
