import { Schema, model, Types, Document } from "mongoose";

// ---------- Main BusAssignment schema ----------
// This is ONLY for temporary overrides to the default Bus<-> User (Driver Role) pairing
// (User.busId stay untouched and remain the "default").
// Resolving "who is actually driving this bus right now" = check here first,
// fall back to the default fields if nothing active is found.

export type AssignmentType = "self_switch" | "substitute";
export type AssignmentStatus = "active" | "reverted" | "expired";

export interface IBusAssignment extends Document {
    schoolId: Types.ObjectId; // tenant scoping, same pattern as rest of EduNest

    busId: Types.ObjectId; // ref BusModel
    userId: Types.ObjectId; // ref UserModel — the driver covering this bus for the override

    type: AssignmentType;

    reason?: string | null;
    createdBy: Types.ObjectId; // ref UserModel — admin for substitute, the driver's own user for self_switch

    validFrom: Date; // date this override takes effect (usually "today")
    validTo: Date; // date this override stops applying
    // substitute: admin picks this explicitly (e.g. covering a week of leave)
    // self_switch: set to the same day, enforced by revertAt below

    revertAt?: Date | null; // self_switch only — next midnight IST.
    // Resolution logic checks `revertAt > now`, so the override naturally stops
    // applying the instant the clock passes midnight even if the nightly cron
    // job that marks status "reverted" hasn't run yet or fails.

    status: AssignmentStatus;

    createdAt: Date;
    updatedAt: Date;
}

const BusAssignmentSchema = new Schema<IBusAssignment>(
    {
        schoolId: { type: Schema.Types.ObjectId, ref: "SchoolModel", required: true },

        busId: { type: Schema.Types.ObjectId, ref: "BusModel", required: true },
        userId: { type: Schema.Types.ObjectId, ref: "UserModel", required: true },

        type: {
            type: String,
            enum: ["self_switch", "substitute"],
            required: true,
        },

        reason: { type: String, default: null },
        createdBy: { type: Schema.Types.ObjectId, ref: "UserModel", required: true },

        validFrom: { type: Date, required: true },
        validTo: { type: Date, required: true },

        revertAt: { type: Date, default: null },

        status: {
            type: String,
            enum: ["active", "reverted", "expired"],
            default: "active",
        },
    },
    { timestamps: true }
);

// "what override is active for this bus right now" — used on every trip start / live map / assignments screen
BusAssignmentSchema.index({ schoolId: 1, busId: 1, status: 1, validFrom: 1, validTo: 1 });
// "what overrides does this driver have" — used on the driver's own trip-start flow
BusAssignmentSchema.index({ schoolId: 1, userId: 1, status: 1 });

export const BusAssignmentModel = model<IBusAssignment>("BusAssignmentModel", BusAssignmentSchema);