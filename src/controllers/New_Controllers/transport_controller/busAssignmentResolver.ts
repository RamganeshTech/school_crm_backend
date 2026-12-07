import { Types } from "mongoose";
import { BusAssignmentModel } from "../../../models/New_Model/transport_model/busAssignment.model.js";

export type AssignmentSource = "default" | "self_switch" | "substitute" | "unassigned";

export interface EffectiveBusAssignment {
    busId: Types.ObjectId | null;
    assignmentType: AssignmentSource;
    assignmentId?: Types.ObjectId; // the override row, if this came from one
}

// Single user — e.g. "what bus is THIS driver actually on right now"
export async function resolveEffectiveBusForUser(
    schoolId: Types.ObjectId,
    userId: Types.ObjectId,
    defaultBusId: Types.ObjectId | null
): Promise<EffectiveBusAssignment> {
    const now = new Date();

    const active = await BusAssignmentModel.findOne({
        schoolId,
        userId,
        status: "active",
        validFrom: { $lte: now },
        validTo: { $gte: now },
    }).sort({ createdAt: -1 }); // most recently created override wins if two somehow overlap

    if (active) {
        return { busId: active.busId, assignmentType: active.type, assignmentId: active._id };
    }

    return { busId: defaultBusId, assignmentType: defaultBusId ? "default" : "unassigned" };
}

// Bulk — for driver lists / directories, so a table of N drivers doesn't do N queries
export async function resolveEffectiveBusesForUsers(
    schoolId: Types.ObjectId,
    users: { _id: Types.ObjectId; busId: Types.ObjectId | null }[]
): Promise<Map<string, EffectiveBusAssignment>> {
    const now = new Date();
    const userIds = users.map((u) => u._id);

    const activeAssignments = await BusAssignmentModel.find({
        schoolId,
        userId: { $in: userIds },
        status: "active",
        validFrom: { $lte: now },
        validTo: { $gte: now },
    }).sort({ createdAt: -1 });

    const byUser = new Map<string, (typeof activeAssignments)[number]>();
    for (const a of activeAssignments) {
        const key = String(a.userId);
        if (!byUser.has(key)) byUser.set(key, a); // first = most recent, since sorted above
    }

    const result = new Map<string, EffectiveBusAssignment>();
    for (const u of users) {
        const override = byUser.get(String(u._id));
        if (override) {
            result.set(String(u._id), {
                busId: override.busId,
                assignmentType: override.type,
                assignmentId: override._id,
            });
        } else {
            result.set(String(u._id), { busId: u.busId, assignmentType: u.busId ? "default" : "unassigned" });
        }
    }
    return result;
}