
// Pure bookkeeping — the resolver already ignores any row whose validTo has
// passed, so driver/bus resolution is correct with or without this job ever
// running. This just flips `status` so history/filters (getAllSubstitutes
// ?status=active, audit screens) don't keep showing stale rows as "active".

export async function revertExpiredAssignments() {
    const now = new Date();

    const [selfSwitchResult, substituteResult] = await Promise.all([
        BusAssignmentModel.updateMany(
            { type: "self_switch", status: "active", validTo: { $lt: now } },
            { $set: { status: "reverted" } }
        ),
        BusAssignmentModel.updateMany(
            { type: "substitute", status: "active", validTo: { $lt: now } },
            { $set: { status: "expired" } }
        ),
    ]);

    return {
        reverted: selfSwitchResult.modifiedCount,
        expired: substituteResult.modifiedCount,
    };
}

import cron from "node-cron"; // adjust import if your fee-status job uses a different scheduler
import { BusAssignmentModel } from "../../models/New_Model/transport_model/busAssignment.model.js";

// 🌟 registers the 00:05 IST job — mirrors scheduleFeeStatusRecomputeCron's shape
export function scheduleAssignmentRevertCron() {
    cron.schedule(
        "5 0 * * *", // a few minutes after midnight IST, so it never races the day's last trip
        async () => {
            const result = await revertExpiredAssignments();
            console.log("[scheduleAssignmentRevertCron]", result);
        },
        { timezone: "Asia/Kolkata" }
    );
}