import { Schema, model, Document, Types } from "mongoose";

export interface IDailyTripLog extends Document {
    schoolId: Types.ObjectId;
    busId: Types.ObjectId;
    date: Date;
    dailyLogNo: string
    enteredBy: Types.ObjectId;
    driverId: Types.ObjectId;
    openingOdometer: number;
    closingOdometer: number;
    kmRun: number;


    trackedKm: number;            // NEW — distance computed from GPS
    kmDiscrepancyFlag: boolean;   // NEW — true if manual vs tracked differ too much
    tripStatus: "ongoing" | "completed"; // NEW — controls whether pings are accepted
    tripStartedAt: Date;          // NEW
    tripEndedAt: Date;            // NEW
    lastTrackedPoint?: {          // NEW — last GPS point used for distance calc
        lat: number;
        lng: number;
        timestamp: Date;
    };
    lastLocation?: {              // NEW — current position, for the live map
        lat: number;
        lng: number;
        speed: number;
        timestamp: Date;
    };

    startSource: string
    endSource: string



    academicYear: string;
    notes?: string;
    createdAt: Date;
    updatedAt: Date;
}

const dailyTripLogSchema = new Schema<IDailyTripLog>(
    {
        schoolId: {
            type: Schema.Types.ObjectId,
            ref: "SchoolModel",
            required: true,
        },
        academicYear: { type: String, default: null, },

        busId: {
            type: Schema.Types.ObjectId,
            ref: "BusModel",
            required: true,
        },
        dailyLogNo: { type: String, default: null },
        date: {
            type: Date,
            default: null,
        },
        driverId: { type: Schema.Types.ObjectId, ref: "UserModel", default: null, },
        enteredBy: { type: Schema.Types.ObjectId, ref: "UserModel", default: null, },
        openingOdometer: { type: Number, default: null, },
        closingOdometer: { type: Number, default: null, },
        kmRun: { type: Number, default: null, },

        // GPS-derived fields
        trackedKm: { type: Number, default: 0 },
        kmDiscrepancyFlag: { type: Boolean, default: false },
        tripStatus: { type: String, enum: ["ongoing", "completed"], default: "ongoing" },
        tripStartedAt: { type: Date, default: null },
        tripEndedAt: { type: Date, default: null },
        lastTrackedPoint: {
            lat: Number,
            lng: Number,
            timestamp: Date,
        },
        lastLocation: {
            lat: Number,
            lng: Number,
            speed: Number,
            timestamp: Date,
        },

        startSource: { type: String, enum: ['manual', 'auto_geofence'], default: 'manual' },
        endSource: { type: String, enum: ['manual', 'auto_geofence'], default: 'manual' },



        notes: { type: String, default: null, },
    },
    { timestamps: true }
);


// Generate dailyLogNo only on creation, scoped per school per year
dailyTripLogSchema.pre("save", async function (next) {
    if (!this.isNew) return next();

    try {
        const currentYear = new Date().getFullYear();
        const Model = this.constructor as typeof DailyTripLogModel;

        const lastLog = await Model.findOne({
            schoolId: this.schoolId,
            // dailyLogNo: { $regex: `^DL-${currentYear}-` },
        })
            .sort({ createdAt: -1 })
            .lean();

        let nextSeq = 1;
        if (lastLog?.dailyLogNo) {
            const lastSeq = parseInt((lastLog.dailyLogNo as any).split("-")[2], 10);
            if (!isNaN(lastSeq)) nextSeq = lastSeq + 1;
        }

        const paddedSeq =
            nextSeq < 10000 ? String(nextSeq).padStart(4, "0") : String(nextSeq);

        this.dailyLogNo = `DL-${currentYear}-${paddedSeq}`;
        next();
    } catch (err) {
        next(err as Error);
    }
});


// Prevent duplicate log entry for same bus, same date, same school
dailyTripLogSchema.index(
    { schoolId: 1, busId: 1 },
);


export const DailyTripLogModel = model<IDailyTripLog>(
    "DailyTripLogModel",
    dailyTripLogSchema
);