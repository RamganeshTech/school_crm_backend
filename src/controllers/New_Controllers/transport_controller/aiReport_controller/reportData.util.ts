// utils/reportData.util.ts
import { Types } from 'mongoose';
import type { IFleetReportFuelRow, IFleetReportHeadline, IFleetReportLearnedRule, IFleetReportWatchlistEntry } from '../../../../models/New_Model/transport_model/aiReport_model/aiFleetReport.model.js';
import { TransportDetectionConfigModel } from '../../../../models/New_Model/transport_model/transportDetectionThreshold.model.js';
import { DailyTripLogModel } from '../../../../models/New_Model/transport_model/dailyTrip.model.js';
import { ClassificationModel } from '../../../../models/New_Model/transport_model/classification_model/classification.model.js';
import { FuelLogModel } from '../../../../models/New_Model/transport_model/fuelLog.model.js';
import { DetectionRuleModel } from '../../../../models/New_Model/transport_model/classification_model/transportDetectionRule.model.js';
import { LocationLogModel } from '../../../../models/New_Model/transport_model/locationLog.model.js';


interface FillWindow {
    litres: number;
    odometerKm: number | null;
    gpsKm: number;
}

export interface IReportDataBundle {
    sources: { trips: number; fuelLogs: number; gpsPings: number; openQuestions: number };
    headline: IFleetReportHeadline;
    watchlistTop: IFleetReportWatchlistEntry[];
    fuelTable: IFleetReportFuelRow[];
    learnedRules: IFleetReportLearnedRule[];
    attendanceFacts: string[]; // raw facts for the AI to narrate, section 4
    serviceFuelFacts: string[]; // raw facts for the AI to narrate, section 5
}

/**
 * Walks fuel logs for one bus in order and builds fill-to-fill windows.
 * Shared by the watchlist and the report so both compute km/L identically.
 * (Your existing getFleetWatchlist controller duplicates this inline —
 * worth pointing it at this function too, so the two never drift.)
 */
function buildFillWindows(busTrips: any[], busFuelLogs: any[]): FillWindow[] {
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
            .filter(t => t.date > prev.date && t.date <= curr.date)
            .reduce((sum, t) => sum + (t.trackedKm || 0), 0);

        windows.push({ litres, odometerKm, gpsKm });
    }
    return windows;
}

function avgKmpl(windows: FillWindow[], useOdometer: boolean): number | null {
    const valid = useOdometer
        ? windows.filter(w => w.odometerKm != null && w.odometerKm > 0)
        : windows.filter(w => w.gpsKm > 0);
    if (!valid.length) return null;
    const sum = valid.reduce((s, w) => s + (useOdometer ? (w.odometerKm as number) : w.gpsKm) / w.litres, 0);
    return Number((sum / valid.length).toFixed(1));
}

export async function buildReportData(
    schoolId: string,
    startDate: Date,
    endDate: Date
): Promise<IReportDataBundle> {
    const schoolObjectId = new Types.ObjectId(schoolId);
    const config = await TransportDetectionConfigModel.getOrCreateForSchool(schoolId);

    /* ---------------- section 1: headline ---------------- */

    const trips = (await DailyTripLogModel.find({
        schoolId: schoolObjectId,
        date: { $gte: startDate, $lte: endDate },
    })
        .populate('busId', 'busNumber registrationNo _id')
        .populate('driverId', 'userName _id')
        .lean()) as any[];

    const totalGpsKm = Number(trips.reduce((s, t) => s + (t.trackedKm || 0), 0).toFixed(1));

    const comparable = trips.filter(t => t.kmRun != null && t.trackedKm != null);
    const totalDriverEnteredKm = comparable.length
        ? Number(comparable.reduce((s, t) => s + t.kmRun, 0).toFixed(1))
        : null;
    const comparableGpsKm = comparable.reduce((s, t) => s + t.trackedKm, 0);
    const discrepancyPct =
        totalDriverEnteredKm != null && comparableGpsKm > 0
            ? Number((((totalDriverEnteredKm - comparableGpsKm) / comparableGpsKm) * 100).toFixed(1))
            : null;

    const [anomalyTotal, anomalyOpen, anomalyResolved, anomalyEscalated] = await Promise.all([
        ClassificationModel.countDocuments({
            schoolId: schoolObjectId,
            createdAt: { $gte: startDate, $lte: endDate },
        }),
        ClassificationModel.countDocuments({
            schoolId: schoolObjectId,
            createdAt: { $gte: startDate, $lte: endDate },
            status: 'open',
        }),
        ClassificationModel.countDocuments({
            schoolId: schoolObjectId,
            createdAt: { $gte: startDate, $lte: endDate },
            status: 'resolved',
        }),
        ClassificationModel.countDocuments({
            schoolId: schoolObjectId,
            createdAt: { $gte: startDate, $lte: endDate },
            status: 'escalated',
        }),
    ]);

    const openQuestions = await ClassificationModel.countDocuments({ schoolId: schoolObjectId, status: 'open' });

    const headline: IFleetReportHeadline = {
        totalGpsKm,
        totalTrips: trips.length,
        totalDriverEnteredKm,
        comparisonSampleTrips: comparable.length,
        discrepancyPct,
        routeAdherencePct: null, // see note in FleetReport.model.ts / getFleetWatchlist
        anomalies: { total: anomalyTotal, open: anomalyOpen, resolved: anomalyResolved, escalated: anomalyEscalated },
    };

    /* ---------------- section 2 + 3: watchlist / fuel ---------------- */

    const busIds = [...new Set(trips.map(t => t.busId?._id?.toString()).filter(Boolean))] as string[];

    const fuelLogs = (await FuelLogModel.find({
        schoolId: schoolObjectId,
        busId: { $in: busIds.map(id => new Types.ObjectId(id)) },
        date: { $gte: startDate, $lte: endDate },
    })
        .sort({ busId: 1, date: 1 })
        .lean()) as any[];

    const tripsByBus = new Map<string, any[]>();
    for (const t of trips) {
        const key = t.busId?._id?.toString();
        if (key) (tripsByBus.get(key) ?? tripsByBus.set(key, []).get(key)!).push(t);
    }
    const fuelByBus = new Map<string, any[]>();
    for (const f of fuelLogs) {
        const key = f.busId.toString();
        if (!fuelByBus.has(key)) fuelByBus.set(key, []);
        fuelByBus.get(key)!.push(f);
    }

    // previous equal-length window, used only as the "baseline" reference
    // for section 3 — your prototype's "30-day median" baseline doesn't
    // exist as stored data yet, so this is the nearest honest substitute
    const periodMs = endDate.getTime() - startDate.getTime();
    const baselineStart = new Date(startDate.getTime() - periodMs);
    const baselineEnd = new Date(startDate.getTime() - 1);
    const baselineTrips = (await DailyTripLogModel.find({
        schoolId: schoolObjectId,
        busId: { $in: busIds.map(id => new Types.ObjectId(id)) },
        date: { $gte: baselineStart, $lte: baselineEnd },
    }).lean()) as any[];
    const baselineFuelLogs = (await FuelLogModel.find({
        schoolId: schoolObjectId,
        busId: { $in: busIds.map(id => new Types.ObjectId(id)) },
        date: { $gte: baselineStart, $lte: baselineEnd },
    })
        .sort({ busId: 1, date: 1 })
        .lean()) as any[];
    const baselineTripsByBus = new Map<string, any[]>();
    for (const t of baselineTrips) {
        const key = t.busId?.toString();
        if (key) (baselineTripsByBus.get(key) ?? baselineTripsByBus.set(key, []).get(key)!).push(t);
    }
    const baselineFuelByBus = new Map<string, any[]>();
    for (const f of baselineFuelLogs) {
        const key = f.busId.toString();
        if (!baselineFuelByBus.has(key)) baselineFuelByBus.set(key, []);
        baselineFuelByBus.get(key)!.push(f);
    }

    const watchlist: IFleetReportWatchlistEntry[] = [];
    const fuelTable: IFleetReportFuelRow[] = [];

    for (const busId of busIds) {
        const busTrips = tripsByBus.get(busId) ?? [];
        const busFuelLogs = fuelByBus.get(busId) ?? [];
        const driverNames = [...new Set(busTrips.map(t => t.driverId?.userName).filter(Boolean))].join(' / ') || '—';

        const windows = buildFillWindows(busTrips, busFuelLogs);
        const kmplGps = avgKmpl(windows, false);
        const kmplOdometer = avgKmpl(windows, true);

        let gapPct: number | null = null;
        let flagged = false;
        if (kmplGps != null && kmplOdometer != null && kmplOdometer > 0) {
            gapPct = Number(((Math.abs(kmplGps - kmplOdometer) / kmplOdometer) * 100).toFixed(1));
            flagged = gapPct > config.thresholds.fuelEfficiencyDeviationPct;
        }
        const risk = gapPct != null ? Math.min(100, Math.round(gapPct * 3)) : 0;

        watchlist.push({
            busId,
            busNumber: busTrips[0]?.busId?.busNumber ?? null,
            registrationNo: busTrips[0]?.busId?.registrationNo ?? null,
            driverNames,
            trips: busTrips.length,
            kmplGps,
            kmplOdometer,
            gapPct,
            flagged,
            risk,
        });

        const baseWindows = buildFillWindows(baselineTripsByBus.get(busId) ?? [], baselineFuelByBus.get(busId) ?? []);
        const kmplBaseline = avgKmpl(baseWindows, false) ?? kmplOdometer; // fall back to odometer reading if no prior-period fills
        const fuelGapPct =
            kmplGps != null && kmplBaseline != null && kmplBaseline > 0
                ? Number((((kmplBaseline - kmplGps) / kmplBaseline) * 100).toFixed(1))
                : null;

        fuelTable.push({
            busId,
            registrationNo: busTrips[0]?.busId?.registrationNo ?? null,
            kmplActual: kmplGps,
            kmplBaseline,
            gapPct: fuelGapPct,
        });
    }

    watchlist.sort((a, b) => b.risk - a.risk);
    const watchlistTop = watchlist.slice(0, 2);

    /* ---------------- section 6: learned rules ---------------- */

    const rulesInRange = await DetectionRuleModel.find({
        schoolId: schoolObjectId,
        createdAt: { $gte: startDate, $lte: endDate },
    }).lean();

    const learnedRules: IFleetReportLearnedRule[] = rulesInRange.map(r => ({
        ruleId: r._id,
        description: r.description,
        hits: r.hits,
        createdInRange: true,
    }));

    /* ---------------- sections 4 & 5: currently placeholder ----------------
       No detectSignals() category yet covers "driver on leave started a
       trip" or "workshop/pump visit matched against a fuel log", so there
       is nothing genuine to pull here. Once those signals are added to
       runTripAnomalyAnalysis, replace this block with a real query against
       ClassificationModel filtered by those categories. */

    const attendanceFacts: string[] = [];
    const serviceFuelFacts: string[] = [];

    const gpsPingCount = await LocationLogModel.countDocuments({
        schoolId: schoolObjectId,
        timestamp: { $gte: startDate.toISOString(), $lte: endDate.toISOString() },
    });

    return {
        sources: { trips: trips.length, fuelLogs: fuelLogs.length, gpsPings: gpsPingCount, openQuestions },
        headline,
        watchlistTop,
        fuelTable,
        learnedRules,
        attendanceFacts,
        serviceFuelFacts,
    };
}