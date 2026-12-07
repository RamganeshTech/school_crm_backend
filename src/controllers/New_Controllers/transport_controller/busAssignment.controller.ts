import type { Response } from "express";
import { Types } from "mongoose";
import { BusAssignmentModel, type AssignmentType } from "../../../models/New_Model/transport_model/busAssignment.model.js";
import type { RoleBasedRequest } from "../../../utils/types.js";
import { BusModel } from "../../../models/New_Model/transport_model/bus.model.js";
import UserModel from "../../../models/New_Model/UserModel/userModel.model.js";
import { createAuditLog } from "../audit_controllers/audit.controllers.js";
// import { BusAssignmentModel } from "../transport_model/busAssignment.model.js"; // adjust path
// import { BusModel } from "../bus_model/bus.model.js"; // adjust path
// import UserModel from "../user_model/user.model.js"; // adjust path
// import { createAuditLog } from "../../utils/auditLog.js"; // adjust path
// import type { RoleBasedRequest } from "../../types/request.js"; // adjust path/type name to match your project

// ---------- helpers ----------

// IST "next midnight" — same approach the prototype itself uses for its clock.
export function nextMidnightIST(): Date {
    const nowIST = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    nowIST.setHours(24, 0, 0, 0);
    return nowIST;
}

// Only one active override should apply to a bus at a time.
// Creating a new one for the same bus supersedes whatever was active before it.
async function expireActiveOverridesForBus(schoolId: Types.ObjectId, busId: string) {
    await BusAssignmentModel.updateMany(
        { schoolId, busId, status: "active" },
        { $set: { status: "expired" } }
    );
}

// ---------- CREATE ----------

export const createSubstitute = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const { busId, userId, reason, validFrom, validTo } = req.body;

        if (!busId || !userId || !validFrom || !validTo) {
            return res.status(400).json({
                ok: false,
                message: "busId, userId, validFrom and validTo are required",
            });
        }

        if (new Date(validTo) < new Date(validFrom)) {
            return res.status(400).json({ ok: false, message: "validTo cannot be before validFrom" });
        }

        const bus = await BusModel.findById(busId);
        if (!bus) {
            return res.status(404).json({ ok: false, message: "Bus not found" });
        }

        const driverUser = await UserModel.findById(userId);
        if (!driverUser || driverUser.role !== "driver") {
            return res.status(404).json({ ok: false, message: "User not found or is not a driver" });
        }

        // const schoolId = req.user.schoolId;
        const schoolId = new Types.ObjectId(req.user.schoolId);

        await expireActiveOverridesForBus(schoolId as Types.ObjectId, busId);

        const substitute = await BusAssignmentModel.create({
            schoolId,
            busId,
            userId,
            type: "substitute",
            reason: reason || null,
            createdBy: req.user._id,
            validFrom,
            validTo,
            status: "active",
        });

        await createAuditLog(req, {
            action: "create",
            module: "busAssignment",
            targetId: substitute._id,
            description: `Substitute driver (${driverUser.userName}) assigned to bus (${bus.busNumber || bus.registrationNo}) from ${validFrom} to ${validTo}`,
            status: "success",
        });

        return res.status(201).json({ ok: true, message: "Substitute assignment created", data: substitute });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error creating substitute assignment", error: err?.message });
    }
};

// ---------- GET ALL ----------
// Optional query params: busId, status

export const getAllSubstitutes = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const { busId, status } = req.query;

        const filter: Record<string, any> = {
            schoolId: req.user.schoolId,
            type: "substitute",
        };

        if (busId) filter.busId = busId;
        if (status) filter.status = status;

        const substitutes = await BusAssignmentModel.find(filter)
            .populate("busId", "busNumber registrationNo")
            .populate("userId", "userName phoneNo")
            .populate("createdBy", "userName")
            .sort({ validFrom: -1 });

        return res.status(200).json({ ok: true, data: substitutes });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error fetching substitute assignments", error: err?.message });
    }
};

// ---------- GET BY ID ----------

export const getSubstituteById = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { id } = req.params;

        if (!id) {
            return res.status(400).json({ ok: false, message: "Assignment id is required" });
        }

        const substitute = await BusAssignmentModel.findOne({ _id: id, type: "substitute" })
            .populate("busId", "busNumber registrationNo _id")
            .populate("userId", "userName phoneNo _id")
            .populate("createdBy", "userName _id");

        if (!substitute) {
            return res.status(404).json({ ok: false, message: "Substitute assignment not found" });
        }

        return res.status(200).json({ ok: true, data: substitute });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error fetching substitute assignment", error: err?.message });
    }
};

// ---------- UPDATE ----------
// Lets admin change the covering driver, dates, reason, or end it early via status.

export const updateSubstitute = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { id } = req.params;
        const { userId, reason, validFrom, validTo, status } = req.body;

        if (!id) {
            return res.status(400).json({ ok: false, message: "Assignment id is required" });
        }

        const substitute = await BusAssignmentModel.findOne({ _id: id, type: "substitute" });
        if (!substitute) {
            return res.status(404).json({ ok: false, message: "Substitute assignment not found" });
        }

        if (userId) {
            const driverUser = await UserModel.findById(userId);
            if (!driverUser || driverUser.role !== "driver") {
                return res.status(404).json({ ok: false, message: "User not found or is not a driver" });
            }
            substitute.userId = userId;
        }

        if (reason !== undefined) substitute.reason = reason;
        if (validFrom) substitute.validFrom = validFrom;
        if (validTo) substitute.validTo = validTo;
        if (status) substitute.status = status;

        if (new Date(substitute.validTo) < new Date(substitute.validFrom)) {
            return res.status(400).json({ ok: false, message: "validTo cannot be before validFrom" });
        }

        await substitute.save();

        await createAuditLog(req, {
            action: "update",
            module: "busAssignment",
            targetId: substitute._id,
            description: `Substitute assignment (${substitute._id}) updated`,
            status: "success",
        });

        return res.status(200).json({ ok: true, message: "Substitute assignment updated", data: substitute });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error updating substitute assignment", error: err?.message });
    }
};







// ---------- TODAY'S ASSIGNMENTS (bus-centric overview) ----------
// One row per bus: who is actually driving it today, and why (default / self_switch / substitute).
// This is the table the Assignments screen shows — it does NOT start from Bus.assignedDriverId,
// because the real default link in this app is User.busId (that's what updateDriverBusId /
// updateOwnBusId both write to) — assignedDriverId on Bus is not the live source of truth here.

interface TodaysAssignmentRow {
    busId: string;
    busNumber: string | null;
    registrationNo: string | null;
    userId: string | null;
    driverName: string | null;
    driverPhone: string | null;
    assignmentType: AssignmentType | "default" | "unassigned";
    assignmentId: string | null; // set only when type is self_switch or substitute
    validTo: Date | null; // set only when type is self_switch or substitute
}

export const getTodaysAssignments = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const schoolId = req.user.schoolId;
        const now = new Date();

        const [buses, activeOverrides, defaultDrivers] = await Promise.all([
            BusModel.find({ schoolId }).select("busNumber registrationNo").lean(),

            BusAssignmentModel.find({
                schoolId,
                status: "active",
                validFrom: { $lte: now },
                validTo: { $gte: now },
            })
                .sort({ createdAt: -1 })
                .lean(),

            UserModel.find({ schoolId, role: "driver", busId: { $ne: null } })
                .select("busId userName phoneNo")
                .lean(),
        ]);

        // one active override per bus — first one wins since sorted by createdAt desc
        const overrideByBus = new Map<string, (typeof activeOverrides)[number]>();
        for (const o of activeOverrides) {
            const key = String(o.busId);
            if (!overrideByBus.has(key)) overrideByBus.set(key, o);
        }

        // a bus's default driver = the driver User whose own busId points at it
        const defaultDriverByBus = new Map<string, (typeof defaultDrivers)[number]>();
        for (const d of defaultDrivers) {
            defaultDriverByBus.set(String(d.busId), d);
        }

        // collect every userId we still need a name for (override drivers not already covered above)
        const overrideUserIds = [...overrideByBus.values()].map((o) => o.userId);
        const overrideUsers = overrideUserIds.length
            ? await UserModel.find({ _id: { $in: overrideUserIds } }).select("userName phoneNo").lean()
            : [];
        const userById = new Map(overrideUsers.map((u) => [String(u._id), u]));

        const rows: TodaysAssignmentRow[] = buses.map((bus) => {
            const busIdStr = String(bus._id);
            const override = overrideByBus.get(busIdStr);

            if (override) {
                const driver = userById.get(String(override.userId));
                return {
                    busId: busIdStr,
                    busNumber: bus.busNumber,
                    registrationNo: bus.registrationNo,
                    userId: String(override.userId),
                    driverName: driver?.userName ?? null,
                    driverPhone: driver?.phoneNo ?? null,
                    assignmentType: override.type,
                    assignmentId: String(override._id),
                    validTo: override.validTo,
                };
            }

            const defaultDriver = defaultDriverByBus.get(busIdStr);
            if (defaultDriver) {
                return {
                    busId: busIdStr,
                    busNumber: bus.busNumber,
                    registrationNo: bus.registrationNo,
                    userId: String(defaultDriver._id),
                    driverName: defaultDriver.userName,
                    driverPhone: defaultDriver.phoneNo ?? null,
                    assignmentType: "default",
                    assignmentId: null,
                    validTo: null,
                };
            }

            return {
                busId: busIdStr,
                busNumber: bus.busNumber,
                registrationNo: bus.registrationNo,
                userId: null,
                driverName: null,
                driverPhone: null,
                assignmentType: "unassigned",
                assignmentId: null,
                validTo: null,
            };
        });

        return res.status(200).json({ ok: true, data: rows });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error fetching today's assignments", error: err?.message });
    }
};




// ---------- helpers ----------

function getTodayBoundsIST() {
    const nowIST = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const startOfDay = new Date(nowIST);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(nowIST);
    endOfDay.setHours(23, 59, 59, 999);
    return { startOfDay, endOfDay };
}

// ---------- KPI CARDS ----------
// Counts assignments whose validity window overlaps today, split by type.

export const getAssignmentKpis = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const schoolId = req.user.schoolId;
        const { startOfDay, endOfDay } = getTodayBoundsIST();

        const overlapsToday = {
            status: "active",
            validFrom: { $lte: endOfDay },
            validTo: { $gte: startOfDay },
        };

        const [selfSwitchesToday, substitutionsToday] = await Promise.all([
            BusAssignmentModel.countDocuments({ schoolId, type: "self_switch", ...overlapsToday }),
            BusAssignmentModel.countDocuments({ schoolId, type: "substitute", ...overlapsToday }),
        ]);

        return res.status(200).json({
            ok: true,
            data: {
                selfSwitchesToday,
                substitutionsToday,
            },
        });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error fetching assignment KPIs", error: err?.message });
    }
};