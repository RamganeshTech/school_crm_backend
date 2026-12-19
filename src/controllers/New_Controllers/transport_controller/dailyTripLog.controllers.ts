import { type Response } from "express";
import type { RoleBasedRequest } from "../../../utils/types.js";
import SchoolModel from "../../../models/New_Model/SchoolModel/schoolModel.model.js";
import { DailyTripLogModel } from "../../../models/New_Model/transport_model/dailyTrip.model.js";
import { createAuditLog } from "../audit_controllers/audit.controllers.js";
import { archiveData } from "../deleteArchieve_controller/deleteArchieve.controller.js";
import { resolveDateRange, type DateRangeType } from "./trasnportUtils.js";
import { Types } from "mongoose"
import { BusModel } from "../../../models/New_Model/transport_model/bus.model.js";
import { LocationLogModel } from "../../../models/New_Model/transport_model/locationLog.model.js";
// import { RoleBasedRequest } from "../types/request.types"; // adjust path as needed
// import { DailyTripLogModel } from "../models/dailyTripLog.model";
// import { SchoolModel } from "../models/school.model"; // adjust path as needed
// import { createAuditLog } from "../utils/auditLog"; // adjust path as needed

// 1. CREATE
export const createDailyTripLog = async (req: RoleBasedRequest, res: Response) => {
    try {

        const { busId, date, openingOdometer, closingOdometer, notes, schoolId } = req.body;
        const enteredBy = req.user?._id;

        if (!busId) {
            return res.status(400).json({
                ok: false,
                message: "busId is required",
            });
        }
        if (!schoolId) {
            return res.status(400).json({
                ok: false,
                message: "schoolId is required",
            });
        }
        if (!date) {
            return res.status(400).json({
                ok: false,
                message: "date is required",
            });
        }
        if (openingOdometer === undefined || closingOdometer === undefined) {
            return res.status(400).json({
                ok: false,
                message: "openingOdometer and closingOdometer are required",
            });
        }

        const opening = parseFloat(openingOdometer);
        const closing = parseFloat(closingOdometer);

        if (isNaN(opening) || isNaN(closing)) {
            return res.status(400).json({
                ok: false,
                message: "Opening Odometer and Closing Odometer must be valid numbers",
            });
        }

        if (opening >= closing) {
            return res.status(400).json({
                ok: false,
                message: "Closing Odometer must be greater than Opening Odometer",
            });
        }

        const school = await SchoolModel.findById(schoolId).lean();
        if (!school) {
            return res.status(404).json({
                ok: false,
                message: "School not found",
            });
        }

        const kmRun = parseFloat((closing - opening).toFixed(2));
        // {Number((Number(formData.closingOdometer) - Number(formData.openingOdometer)).toFixed(2))} km

        const newLog = await DailyTripLogModel.create({
            schoolId,
            busId,
            date,
            enteredBy,
            openingOdometer: opening,
            closingOdometer: closing,
            kmRun,
            academicYear: school.currentAcademicYear,
            notes,
        });

        await createAuditLog(req, {
            action: "create",
            module: "dailyTripLog",
            targetId: newLog._id,
            description: `daily trip log created (${newLog._id})`,
            status: "success",
        });

        return res.status(201).json({
            ok: true,
            message: "Daily trip log created successfully",
            data: newLog,
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to create daily trip log",
        });
    }
};

// 2. UPDATE
export const updateDailyTripLog = async (
    req: RoleBasedRequest,
    res: Response
) => {
    try {
        const { id } = req.params;
        const { busId, date, openingOdometer, closingOdometer, notes, schoolId } =
            req.body;

        const existingLog = await DailyTripLogModel.findOne({
            _id: id,
            schoolId,
        });

        if (!existingLog) {
            return res.status(404).json({
                ok: false,
                message: "Daily trip log not found",
            });
        }

        const opening =
            openingOdometer !== undefined
                ? parseFloat(openingOdometer)
                : existingLog.openingOdometer;
        const closing =
            closingOdometer !== undefined
                ? parseFloat(closingOdometer)
                : existingLog.closingOdometer;

        if (isNaN(opening) || isNaN(closing)) {
            return res.status(400).json({
                ok: false,
                message: "Opening Odometer and Closing Odometer must be valid numbers",
            });
        }

        if (opening >= closing) {
            return res.status(400).json({
                ok: false,
                message: "Closing Odometer must be greater than Opening Odometer",
            });
        }

        existingLog.busId = busId || existingLog.busId;
        existingLog.date = date || existingLog.date;
        existingLog.openingOdometer = opening;
        existingLog.closingOdometer = closing;
        existingLog.kmRun = parseFloat((closing - opening).toFixed(2));
        existingLog.notes = notes !== undefined ? notes : existingLog.notes;

        await existingLog.save();

        await createAuditLog(req, {
            action: "update",
            module: "dailyTripLog",
            targetId: existingLog._id,
            description: `daily trip log updated (${existingLog._id})`,
            status: "success",
        });

        return res.status(200).json({
            ok: true,
            message: "Daily trip log updated successfully",
            data: existingLog,
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to update daily trip log",
        });
    }
};

// 3. GET ALL (paginated / infinite loading)
export const getAllDailyTripLogs = async (
    req: RoleBasedRequest,
    res: Response
) => {
    try {
        const {
            busId,
            academicYear,
            schoolId,
            search,
            fromDate,
            toDate,
            minKmRun,
            maxKmRun,
            minOpeningOdometer,
            maxOpeningOdometer,
            minClosingOdometer,
            maxClosingOdometer,
        } = req.query;

        const page = parseInt(req.query.page as string) || 1;
        const limit = parseInt(req.query.limit as string) || 20;
        const skip = (page - 1) * limit;

        if (!schoolId) {
            return res.status(400).json({
                ok: false,
                message: "schoolId is required",
            });
        }

        const filter: Record<string, any> = { schoolId };
        if (busId) filter.busId = busId;
        if (academicYear) filter.academicYear = academicYear;

        // Date range
        if (fromDate || toDate) {
            filter.date = {};
            if (fromDate) filter.date.$gte = new Date(fromDate as string);
            if (toDate) filter.date.$lte = new Date(toDate as string);
        }

        // kmRun range
        // if (minKmRun || maxKmRun) {
        //     filter.kmRun = {};
        //     if (minKmRun) filter.kmRun.$gte = Number(minKmRun);
        //     if (maxKmRun) filter.kmRun.$lte = Number(maxKmRun);
        // }

        // // opening odometer range
        // if (minOpeningOdometer || maxOpeningOdometer) {
        //     filter.openingOdometer = {};
        //     if (minOpeningOdometer) filter.openingOdometer.$gte = Number(minOpeningOdometer);
        //     if (maxOpeningOdometer) filter.openingOdometer.$lte = Number(maxOpeningOdometer);
        // }

        // // closing odometer range
        // if (minClosingOdometer || maxClosingOdometer) {
        //     filter.closingOdometer = {};
        //     if (minClosingOdometer) filter.closingOdometer.$gte = Number(minClosingOdometer);
        //     if (maxClosingOdometer) filter.closingOdometer.$lte = Number(maxClosingOdometer);
        // }

        // kmRun range (also allow docs where kmRun is null/unset, e.g. GPS-tracked trips not yet closed)
        if (minKmRun || maxKmRun) {
            const kmRunRange: Record<string, any> = {};
            if (minKmRun) kmRunRange.$gte = Number(minKmRun);
            if (maxKmRun) kmRunRange.$lte = Number(maxKmRun);
            filter.$and = (filter.$and || []).concat([
                { $or: [{ kmRun: kmRunRange }, { kmRun: null }] }
            ]);
        }

        // opening odometer range (also allow null/unset)
        if (minOpeningOdometer || maxOpeningOdometer) {
            const openingRange: Record<string, any> = {};
            if (minOpeningOdometer) openingRange.$gte = Number(minOpeningOdometer);
            if (maxOpeningOdometer) openingRange.$lte = Number(maxOpeningOdometer);
            filter.$and = (filter.$and || []).concat([
                { $or: [{ openingOdometer: openingRange }, { openingOdometer: null }] }
            ]);
        }

        // closing odometer range (also allow null/unset)
        if (minClosingOdometer || maxClosingOdometer) {
            const closingRange: Record<string, any> = {};
            if (minClosingOdometer) closingRange.$gte = Number(minClosingOdometer);
            if (maxClosingOdometer) closingRange.$lte = Number(maxClosingOdometer);
            filter.$and = (filter.$and || []).concat([
                { $or: [{ closingOdometer: closingRange }, { closingOdometer: null }] }
            ]);
        }

        // search: dailyLogNo + notes
        if (search) {
            const searchRegex = new RegExp(String(search).trim(), "i");
            filter.$or = [
                { dailyLogNo: searchRegex },
                { notes: searchRegex },
                // { kmRun: searchRegex },
            ];
        }

        const [logs, total] = await Promise.all([
            DailyTripLogModel.find(filter)
                .populate("busId", "busNumber registrationNo")
                .populate("enteredBy", "userName _id")
                .sort({ date: -1, createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            DailyTripLogModel.countDocuments(filter),
        ]);

        const hasMore = skip + logs.length < total;

        return res.status(200).json({
            ok: true,
            message: "Daily trip logs fetched successfully",
            data: logs,
            pagination: {
                page,
                limit,
                total,
                hasMore,
                totalPages: Math.ceil(total / limit),
            },
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to fetch daily trip logs",
        });
    }
};

// 4. GET BY ID
export const getDailyTripLogById = async (
    req: RoleBasedRequest,
    res: Response
) => {
    try {
        const { id } = req.params;

        const log = await DailyTripLogModel.findOne({ _id: id })
            .populate("busId", "busNumber registrationNo")
            .populate("enteredBy", "name");

        if (!log) {
            return res.status(404).json({
                ok: false,
                message: "Daily trip log not found",
            });
        }

        return res.status(200).json({
            ok: true,
            message: "Daily trip log fetched successfully",
            data: log,
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to fetch daily trip log",
        });
    }
};

// 5. DELETE
export const deleteDailyTripLog = async (
    req: RoleBasedRequest,
    res: Response
) => {
    try {
        const { id } = req.params;

        const log = await DailyTripLogModel.findOneAndDelete({
            _id: id,
        });

        if (!log) {
            return res.status(404).json({
                ok: false,
                message: "Daily trip log not found",
            });
        }

        // 2. CALL THE ARCHIVE UTILITY
        await archiveData({
            schoolId: log.schoolId,
            category: "dailyTripLog",
            originalId: log._id,
            deletedData: log.toObject(), // Convert Mongoose doc to plain object
            deletedBy: req?.user?._id! || null,
            reason: null, // Optional reason from body
        });

        await createAuditLog(req, {
            action: "delete",
            module: "dailyTripLog",
            targetId: log._id,
            description: `daily trip log deleted (${log._id})`,
            status: "success",
        });

        return res.status(200).json({
            ok: true,
            message: "Daily trip log deleted successfully",
            data: log,
        });
    } catch (error: any) {
        return res.status(500).json({
            ok: false,
            message: error?.message || "Failed to delete daily trip log",
        });
    }
};







export const getDailyTripAnalytics = async (req: RoleBasedRequest, res: Response) => {
    try {
        const schoolId = req.params.schoolId

        if (!schoolId) {
            return res.status(400).json({ ok: false, message: "schoolId is required" });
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

        const matchStage = {
            schoolId: new Types.ObjectId(schoolId),
            date: { $gte: startDate, $lte: endDate },
        };

        // ---- 1. Overall summary ----
        const [summary] = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: null,
                    totalKmRun: { $sum: "$kmRun" },
                    totalTrips: { $sum: 1 },
                    avgKmPerTrip: { $avg: "$kmRun" },
                    maxKmInADay: { $max: "$kmRun" },
                    minKmInADay: { $min: "$kmRun" },
                },
            },
        ]);

        // ---- 2. Bus-wise breakdown ----
        const busWiseBreakdown = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: "$busId",
                    totalKmRun: { $sum: "$kmRun" },
                    totalTrips: { $sum: 1 },
                    avgKmPerTrip: { $avg: "$kmRun" },
                },
            },
            {
                $lookup: {
                    from: BusModel.collection.name,
                    localField: "_id",
                    foreignField: "_id",
                    as: "bus",
                },
            },
            { $unwind: { path: "$bus", preserveNullAndEmptyArrays: true } },
            {
                $project: {
                    _id: 0,
                    busId: "$_id",
                    busNumber: "$bus.busNumber",
                    registrationNo: "$bus.registrationNo",
                    totalKmRun: 1,
                    totalTrips: 1,
                    avgKmPerTrip: { $round: ["$avgKmPerTrip", 2] },
                },
            },
            { $sort: { totalKmRun: -1 } },
        ]);

        // ---- 3. Daily trend (for chart) ----
        const dailyTrend = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m-%d", date: "$date" } },
                    totalKmRun: { $sum: "$kmRun" },
                    totalTrips: { $sum: 1 },
                },
            },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, date: "$_id", totalKmRun: 1, totalTrips: 1 } },
        ]);

        // ---- 4. Data integrity: odometer mismatch (closing - opening != kmRun) ----
        // ---- 4. Bus-wise Daily Trend (Multi-line chart) ----
        const busDailyTrend = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: {
                        date: { $dateToString: { format: "%Y-%m-%d", date: "$date" } },
                        busId: "$busId"
                    },
                    dailyKmRun: { $sum: "$kmRun" }
                }
            },
            {
                $lookup: {
                    from: BusModel.collection.name,
                    localField: "_id.busId",
                    foreignField: "_id",
                    as: "bus"
                }
            },
            { $unwind: { path: "$bus", preserveNullAndEmptyArrays: true } },
            {
                $project: {
                    _id: 0,
                    date: "$_id.date",
                    busId: "$_id.busId",
                    busNumber: "$bus.busNumber",
                    registrationNo: "$bus.registrationNo",
                    dailyKmRun: 1
                }
            },
            { $sort: { date: 1 } }
        ]);


        // ---- 5. Buses with zero logs in range (idle/unused) ----
        const activeBusIds = await DailyTripLogModel.distinct("busId", matchStage);
        const idleBuses = await BusModel.find({
            schoolId: new Types.ObjectId(schoolId),
            _id: { $nin: activeBusIds },
        }).select("busNumber registrationNo");

        return res.status(200).json({
            ok: true,
            data: {
                range: { rangeType, startDate, endDate },
                summary: summary || {
                    totalKmRun: 0,
                    totalTrips: 0,
                    avgKmPerTrip: 0,
                    maxKmInADay: 0,
                    minKmInADay: 0,
                },
                busWiseBreakdown,
                dailyTrend,
                busDailyTrend, // <-- Added new data,
                idleBuses,
            },
        });
    } catch (error: any) {
        console.error("getDailyTripAnalytics error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error" });
    }
};



export const getBusTripAnalyticsByBusId = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { busId } = req.params;

        if (!busId) {
            return res.status(400).json({ ok: false, message: "busId is required" });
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

        const matchStage = {
            busId: new Types.ObjectId(busId),
            date: { $gte: startDate, $lte: endDate },
        };

        // ---- 1. Overall summary for this bus in the range ----
        const [summary] = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: null,
                    totalKmRun: { $sum: "$kmRun" },
                    totalTrips: { $sum: 1 },
                    avgKmPerTrip: { $avg: "$kmRun" },
                    maxKmInADay: { $max: "$kmRun" },
                    minKmInADay: { $min: "$kmRun" },
                },
            },
        ]);

        // ---- 2. Daily trend (line/bar chart for day/week/month/custom views) ----
        const dailyTrend = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m-%d", date: "$date" } },
                    totalKmRun: { $sum: "$kmRun" },
                    totalTrips: { $sum: 1 },
                },
            },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, date: "$_id", totalKmRun: 1, totalTrips: 1 } },
        ]);

        // ---- 3. Monthly trend (bar chart for year view) ----
        const monthlyTrend = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m", date: "$date" } },
                    totalKmRun: { $sum: "$kmRun" },
                    totalTrips: { $sum: 1 },
                },
            },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, month: "$_id", totalKmRun: 1, totalTrips: 1 } },
        ]);

        // ---- 4. Bus basic info (for display in the UI) ----
        const bus = await BusModel.findById(busId).select("busNumber registrationNo");

        return res.status(200).json({
            ok: true,
            data: {
                bus,
                range: { rangeType, startDate, endDate },
                summary: summary || {
                    totalKmRun: 0,
                    totalTrips: 0,
                    avgKmPerTrip: 0,
                    maxKmInADay: 0,
                    minKmInADay: 0,
                },
                dailyTrend,
                monthlyTrend,
            },
        });
    } catch (error: any) {
        console.error("getBusTripAnalyticsByBusId error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error" });
    }
};



export const getBusKmComparisonChart = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { busId } = req.params;

        if (!busId) {
            return res.status(400).json({ ok: false, message: "busId is required" });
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

        const matchStage = {
            busId: new Types.ObjectId(busId),
            date: { $gte: startDate, $lte: endDate },
        };

        const chartData = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $project: {
                    date: 1,
                    trackedKm: { $ifNull: ["$trackedKm", 0] },
                    hasOdometerEntry: {
                        $and: [
                            { $ne: ["$openingOdometer", null] },
                            { $ne: ["$closingOdometer", null] },
                        ],
                    },
                    odometerKm: {
                        $cond: [
                            {
                                $and: [
                                    { $ne: ["$openingOdometer", null] },
                                    { $ne: ["$closingOdometer", null] },
                                ],
                            },
                            { $subtract: ["$closingOdometer", "$openingOdometer"] },
                            0,
                        ],
                    },
                },
            },
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m-%d", date: "$date" } },
                    trackedKm: { $sum: "$trackedKm" },
                    odometerKm: { $sum: "$odometerKm" },
                    odometerEntryCount: { $sum: { $cond: ["$hasOdometerEntry", 1, 0] } },
                    logCount: { $sum: 1 },
                },
            },
            { $sort: { _id: 1 } },
            {
                $project: {
                    _id: 0,
                    date: "$_id",
                    trackedKm: { $round: ["$trackedKm", 1] },
                    odometerKm: { $round: ["$odometerKm", 1] },
                    hasManualEntry: { $gt: ["$odometerEntryCount", 0] },
                    gapKm: {
                        $round: [
                            { $subtract: ["$trackedKm", "$odometerKm"] },
                            1,
                        ],
                    },
                    gapPct: {
                        $cond: [
                            { $gt: ["$odometerKm", 0] },
                            {
                                $round: [
                                    {
                                        $multiply: [
                                            {
                                                $divide: [
                                                    { $subtract: ["$trackedKm", "$odometerKm"] },
                                                    "$odometerKm",
                                                ],
                                            },
                                            100,
                                        ],
                                    },
                                    1,
                                ],
                            },
                            null,
                        ],
                    },
                },
            },
        ]);

        const [summary] = await DailyTripLogModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: null,
                    totalTrackedKm: { $sum: { $ifNull: ["$trackedKm", 0] } },
                    totalOdometerKm: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $ne: ["$openingOdometer", null] },
                                        { $ne: ["$closingOdometer", null] },
                                    ],
                                },
                                { $subtract: ["$closingOdometer", "$openingOdometer"] },
                                0,
                            ],
                        },
                    },
                    daysWithManualEntry: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $ne: ["$openingOdometer", null] },
                                        { $ne: ["$closingOdometer", null] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                    totalLogs: { $sum: 1 },
                },
            },
        ]);

        const bus = await BusModel.findById(busId).select("busNumber registrationNo");

        const roundedSummary = summary
            ? {
                totalTrackedKm: Math.round(summary.totalTrackedKm * 10) / 10,
                totalOdometerKm: Math.round(summary.totalOdometerKm * 10) / 10,
                daysWithManualEntry: summary.daysWithManualEntry,
                totalLogs: summary.totalLogs,
            }
            : {
                totalTrackedKm: 0,
                totalOdometerKm: 0,
                daysWithManualEntry: 0,
                totalLogs: 0,
            };

        return res.status(200).json({
            ok: true,
            data: {
                bus,
                range: { rangeType, startDate, endDate },
                summary: roundedSummary,
                chartData,
            },
        });
    } catch (error: any) {
        console.error("getBusKmComparisonChart error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error" });
    }
};



type Point = { lat: number; lng: number };

const EARTH_RADIUS_M = 6371000;

function haversineMeters(a: Point, b: Point) {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Resamples a raw path into `count` evenly-spaced points along its total length.
// This is what lets two trips of the SAME route, but with different ping density
// or slightly different stop durations, compare as identical.
function resamplePath(points: Point[], count: number): Point[] {
    if (points.length < 2) return points;

    const segLens: number[] = [];
    let total = 0;
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        if (!p1 || !p2) continue;
        const d = haversineMeters(p1, p2);
        segLens.push(d);
        total += d;
    }

    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last) return points;
    if (total === 0) return [first];

    const result: Point[] = [first];
    for (let k = 1; k < count; k++) {
        const target = (total * k) / count;
        let covered = 0;
        for (let i = 0; i < segLens.length; i++) {
            const segLen = segLens[i];
            if (segLen === undefined) continue;
            if (covered + segLen >= target) {
                const remain = target - covered;
                const ratio = segLen === 0 ? 0 : remain / segLen;
                const a = points[i];
                const b = points[i + 1];
                if (!a || !b) break;
                result.push({
                    lat: a.lat + (b.lat - a.lat) * ratio,
                    lng: a.lng + (b.lng - a.lng) * ratio,
                });
                break;
            }
            covered += segLen;
        }
    }
    result.push(last);
    return result;
}

// Snaps a point to a coarse grid (metres) so two trips on the same road produce
// an identical signature point despite a few metres of GPS drift.
const METERS_PER_DEG_LAT = 111320;
function snapPoint(p: Point, gridMeters: number): Point {
    const latStep = gridMeters / METERS_PER_DEG_LAT;
    const metersPerDegLng = METERS_PER_DEG_LAT * Math.cos((p.lat * Math.PI) / 180);
    const lngStep = gridMeters / metersPerDegLng;
    return {
        lat: +(Math.round(p.lat / latStep) * latStep).toFixed(6),
        lng: +(Math.round(p.lng / lngStep) * lngStep).toFixed(6),
    };
}

function routeSignature(points: Point[], gridMeters: number): string {
    return points.map((p) => {
        const s = snapPoint(p, gridMeters);
        return `${s.lat},${s.lng}`;
    }).join("|");
}

export const getBusTravelledRoutes = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { busId } = req.params;

        if (!busId) {
            return res.status(400).json({ ok: false, message: "busId is required" });
        }

        const rangeType = (req.query.rangeType as DateRangeType) || "month";
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;
        // bigger = more forgiving when matching two trips as "the same route"
        const gridMeters = req.query.gridMeters ? Number(req.query.gridMeters) : 25;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        const trips = await DailyTripLogModel.find({
            busId: new Types.ObjectId(busId),
            date: { $gte: startDate, $lte: endDate },
        }).select("_id date");

        if (!trips.length) {
            return res.status(200).json({
                ok: true,
                data: { range: { rangeType, startDate, endDate }, totalTrips: 0, paths: [] },
            });
        }

        const tripIds = trips.map((t) => t._id);
        const tripDateMap = new Map(trips.map((t) => [String(t._id), t.date]));

        const pingsByTrip = await LocationLogModel.aggregate([
            { $match: { tripId: { $in: tripIds }, usedForDistance: true } },
            { $sort: { tripId: 1, timestamp: 1 } },
            { $group: { _id: "$tripId", points: { $push: { lat: "$lat", lng: "$lng" } } } },
        ]);

        // ---- Group trips whose paths are effectively the same route ----
        const groups = new Map<
            string,
            {
                coordinates: [number, number][];
                frequency: number;
                tripIds: string[];
                dates: (Date | undefined)[];
            }
        >();

        const RESAMPLE_POINTS = 16;

        for (const trip of pingsByTrip) {
            const tripIdStr = String(trip._id);
            const rawPoints: Point[] = trip.points;
            if (rawPoints.length < 2) continue;

            const resampled = resamplePath(rawPoints, RESAMPLE_POINTS);
            const signature = routeSignature(resampled, gridMeters);

            const existing = groups.get(signature);
            if (existing) {
                existing.frequency += 1;
                existing.tripIds.push(tripIdStr);
                existing.dates.push(tripDateMap.get(tripIdStr));
            } else {
                groups.set(signature, {
                    // full-resolution raw path of the FIRST trip matched to this signature
                    // is what we draw — the signature was only used to find the match
                    coordinates: rawPoints.map((p) => [p.lat, p.lng]),
                    frequency: 1,
                    tripIds: [tripIdStr],
                    dates: [tripDateMap.get(tripIdStr)],
                });
            }
        }

        const paths = Array.from(groups.values())
            .sort((a, b) => b.frequency - a.frequency)
            .map((g, i) => ({
                routeId: `R${i + 1}`,
                coordinates: g.coordinates,
                startPoint: g.coordinates[0],
                endPoint: g.coordinates[g.coordinates.length - 1],
                frequency: g.frequency,
                tripIds: g.tripIds,
                lastTravelledAt:
                    g.dates.filter(Boolean).sort((a: any, b: any) => b - a)[0] || null,
            }));

        const bus = await BusModel.findById(busId).select("busNumber registrationNo");

        return res.status(200).json({
            ok: true,
            data: {
                bus,
                range: { rangeType, startDate, endDate },
                gridMeters,
                totalTrips: trips.length,
                totalDistinctRoutes: paths.length,
                paths,
            },
        });
    } catch (error: any) {
        console.error("getBusTravelledRoutes error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error" });
    }
};