import { Schema, model, Types, Document, Model } from "mongoose";

// ---------- Defaults ----------
// Mirrored from the prototype's "Detection Rules" tab. Exported so the
// Clarifications/scoring engine and any "reset to defaults" action can
// reuse the same values instead of duplicating them.

export interface IThresholds {
    pingIntervalMovingSec: number;
    pingIntervalStationarySec: number;
    haltRadiusM: number;
    haltMinDurationMin: number;
    routeStopGeofenceRadiusM: number;
    breakNudgeFirstMin: number;
    breakNudgeSecondMin: number;
    breakFlagMin: number;
    autoCloseDepotMin: number;
    routeCorridorWidthM: number;
    adherenceFlagPct: number;
    fuelEfficiencyDeviationPct: number;
    odometerGpsGapPct: number;
    maxTripHours: number;
    escalateUnansweredHours: number;
    learningPeriodSchoolDays: number;
    minVehicleSpeedKmh: number;
    minTripDurationMin: number;
    minRecurrenceForRouteSuggestion: number;
    minUnmatchedCorridorKm: number;
    minUnmatchedPointDwellMin: number;
    defaultCorridorWidthM: number;
    defaultPointRadiusM: number;
}

export interface IMisuseWeights {
    trackerVsPhoneMismatch: number;
    corridorAdherenceAndStops: number;
    motionSignature: number;
    deviceSignals: number;
    rosterSignals: number;
}


export const DEFAULT_THRESHOLDS: IThresholds = Object.freeze({
    pingIntervalMovingSec: 15,
    pingIntervalStationarySec: 60,
    haltRadiusM: 50,
    haltMinDurationMin: 2,
    routeStopGeofenceRadiusM: 75,
    breakNudgeFirstMin: 8,
    breakNudgeSecondMin: 15,
    breakFlagMin: 30,
    autoCloseDepotMin: 20,
    routeCorridorWidthM: 150,
    adherenceFlagPct: 85,
    fuelEfficiencyDeviationPct: 15,  // This means a fuel efficiency difference greater than 15% will be flagged.
    odometerGpsGapPct: 10,
    maxTripHours: 6,
    escalateUnansweredHours: 24,
    learningPeriodSchoolDays: 10,

    minVehicleSpeedKmh: 15, 
    minTripDurationMin : 3, 

    minRecurrenceForRouteSuggestion: 2,  //occurrences before Gemini gets called
    minUnmatchedCorridorKm: 0.3,         // ignore unmatched segments shorter than this (GPS jitter / tiny detour, not a real route
    minUnmatchedPointDwellMin: 5,   // ignore stationary-off-geofence spots shorter than this (jitter, not a real stop) (how many minutes the bus stays in one place)
    defaultCorridorWidthM: 150, // buffer width given to a new corridor candidate
    defaultPointRadiusM: 50,   // radius given to a new point candidate

});

export const DEFAULT_MISUSE_WEIGHTS: IMisuseWeights = Object.freeze({
    trackerVsPhoneMismatch: 40,
    corridorAdherenceAndStops: 30,
    motionSignature: 15,
    deviceSignals: 10,
    rosterSignals: 5,
});

// ---------- Sub-schemas ----------

export interface ILearnedRouteProfile {
    _id: Types.ObjectId;
    routeId: Types.ObjectId; // ref GeoFenceModel
    stopDwellP95Min: number | null;
    speedBandMinKmh: number | null;
    speedBandMaxKmh: number | null;
    sampleSize: number;
    learnedAt: Date | null;
}

export interface IConfigHistoryEntry {
    _id: Types.ObjectId;
    version: number;
    changedBy: Types.ObjectId | null; // ref UserModel
    changedAt: Date;
    diff: Record<string, { from: unknown; to: unknown }> | null;
}

const ThresholdsSchema = new Schema<IThresholds>(
    {
        pingIntervalMovingSec: { type: Number, default: DEFAULT_THRESHOLDS.pingIntervalMovingSec, min: 5 },
        pingIntervalStationarySec: { type: Number, default: DEFAULT_THRESHOLDS.pingIntervalStationarySec, min: 15 },
        haltRadiusM: { type: Number, default: DEFAULT_THRESHOLDS.haltRadiusM, min: 10 },
        haltMinDurationMin: { type: Number, default: DEFAULT_THRESHOLDS.haltMinDurationMin, min: 1 },
        routeStopGeofenceRadiusM: { type: Number, default: DEFAULT_THRESHOLDS.routeStopGeofenceRadiusM, min: 10 },
        breakNudgeFirstMin: { type: Number, default: DEFAULT_THRESHOLDS.breakNudgeFirstMin, min: 1 },
        breakNudgeSecondMin: { type: Number, default: DEFAULT_THRESHOLDS.breakNudgeSecondMin, min: 1 },
        breakFlagMin: { type: Number, default: DEFAULT_THRESHOLDS.breakFlagMin, min: 1 },
        autoCloseDepotMin: { type: Number, default: DEFAULT_THRESHOLDS.autoCloseDepotMin, min: 1 },
        routeCorridorWidthM: { type: Number, default: DEFAULT_THRESHOLDS.routeCorridorWidthM, min: 20 },
        adherenceFlagPct: { type: Number, default: DEFAULT_THRESHOLDS.adherenceFlagPct, min: 0, max: 100 },
        fuelEfficiencyDeviationPct: { type: Number, default: DEFAULT_THRESHOLDS.fuelEfficiencyDeviationPct, min: 0, max: 100 },
        odometerGpsGapPct: { type: Number, default: DEFAULT_THRESHOLDS.odometerGpsGapPct, min: 0, max: 100 },
        maxTripHours: { type: Number, default: DEFAULT_THRESHOLDS.maxTripHours, min: 1 },
        escalateUnansweredHours: { type: Number, default: DEFAULT_THRESHOLDS.escalateUnansweredHours, min: 1 },
        learningPeriodSchoolDays: { type: Number, default: DEFAULT_THRESHOLDS.learningPeriodSchoolDays, min: 1 },
        minVehicleSpeedKmh: { type: Number, default: DEFAULT_THRESHOLDS.minVehicleSpeedKmh, min: 1 },
        minTripDurationMin : { type: Number, default: DEFAULT_THRESHOLDS.minTripDurationMin , min: 1 },
        minRecurrenceForRouteSuggestion: { type: Number, default: DEFAULT_THRESHOLDS.minRecurrenceForRouteSuggestion, min: 1 },
        minUnmatchedCorridorKm: { type: Number, default: DEFAULT_THRESHOLDS.minUnmatchedCorridorKm, min: 0.1 },
        minUnmatchedPointDwellMin: { type: Number, default: DEFAULT_THRESHOLDS.minUnmatchedPointDwellMin, min: 1 },
        defaultCorridorWidthM: { type: Number, default: DEFAULT_THRESHOLDS.defaultCorridorWidthM, min: 1 },
        defaultPointRadiusM: { type: Number, default: DEFAULT_THRESHOLDS.defaultPointRadiusM, min: 1 },
    },
    { _id: false }
);

const MisuseWeightsSchema = new Schema<IMisuseWeights>(
    {
        trackerVsPhoneMismatch: { type: Number, default: DEFAULT_MISUSE_WEIGHTS.trackerVsPhoneMismatch, min: 0, max: 100 },
        corridorAdherenceAndStops: { type: Number, default: DEFAULT_MISUSE_WEIGHTS.corridorAdherenceAndStops, min: 0, max: 100 },
        motionSignature: { type: Number, default: DEFAULT_MISUSE_WEIGHTS.motionSignature, min: 0, max: 100 },
        deviceSignals: { type: Number, default: DEFAULT_MISUSE_WEIGHTS.deviceSignals, min: 0, max: 100 },
        rosterSignals: { type: Number, default: DEFAULT_MISUSE_WEIGHTS.rosterSignals, min: 0, max: 100 },
    },
    { _id: false }
);

// Filled in by a learning job once a route has enough school-day samples
// (thresholds.learningPeriodSchoolDays). Until then the scoring engine
// should fall back to the global thresholds above.
const LearnedRouteProfileSchema = new Schema<ILearnedRouteProfile>(
    {
        routeId: { type: Schema.Types.ObjectId, ref: "GeoFenceModel", required: true },
        stopDwellP95Min: { type: Number, default: null },
        speedBandMinKmh: { type: Number, default: null },
        speedBandMaxKmh: { type: Number, default: null },
        sampleSize: { type: Number, default: 0 },
        learnedAt: { type: Date, default: null },
    },
    { _id: true }
);

// // One entry per saved change, so "why did the score change" is always answerable.
// const ConfigHistorySchema = new Schema<IConfigHistoryEntry>(
//     {
//         version: { type: Number, required: true },
//         changedBy: { type: Schema.Types.ObjectId, ref: "UserModel", default: null },
//         changedAt: { type: Date, default: Date.now },
//         // Set by the controller before save(): { "thresholds.breakFlagMin": { from: 30, to: 25 } }
//         diff: { type: Schema.Types.Mixed, default: null },
//     },
//     { _id: true }
// );

// ---------- Main schema ----------

export interface ITransportDetectionConfig extends Document {
    schoolId: Types.ObjectId; // tenant scoping, same pattern as rest of the project

    thresholds: IThresholds;
    misuseWeights: IMisuseWeights;
    learnedPerRoute: ILearnedRouteProfile[];

    version: number;
    updatedBy: Types.ObjectId | null;
    // history: IConfigHistoryEntry[];

    // transient, not persisted: the controller sets this before save() so
    // the pre-save hook can record what changed without recomputing a diff itself
    _pendingDiff?: Record<string, { from: unknown; to: unknown }>;

    createdAt: Date;
    updatedAt: Date;
}

// Typed statics so `this` inside them (and the return type of the call site)
// resolve correctly instead of falling back to `any`.
export interface ITransportDetectionConfigModel extends Model<ITransportDetectionConfig> {
    getOrCreateForSchool(schoolId: Types.ObjectId | string): Promise<ITransportDetectionConfig>;
}

const TransportDetectionConfigSchema = new Schema<
    ITransportDetectionConfig,
    ITransportDetectionConfigModel
>(
    {
        schoolId: {
            type: Schema.Types.ObjectId,
            ref: "SchoolModel",
            required: true,
            unique: true, // one active config per school
        },

        thresholds: { type: ThresholdsSchema, default: () => ({}) },
        misuseWeights: { type: MisuseWeightsSchema, default: () => ({}) },
        learnedPerRoute: { type: [LearnedRouteProfileSchema], default: [] },

        version: { type: Number, default: 1 },
        updatedBy: { type: Schema.Types.ObjectId, ref: "UserModel", default: null },
        // history: { type: [ConfigHistorySchema], default: [] },
    },
    { timestamps: true }
);

// ---------- Validation ----------

// Weights are a 0-100 split used directly as the misuse-score formula's
// coefficients (prototype scenario "a": 40 + 30 + 15 + 10 + 5 = 100).
TransportDetectionConfigSchema.pre("validate", function (this: ITransportDetectionConfig, next) {
    const w = this.misuseWeights;
    const sum =
        w.trackerVsPhoneMismatch +
        w.corridorAdherenceAndStops +
        w.motionSignature +
        w.deviceSignals +
        w.rosterSignals;
    if (sum !== 100) {
        return next(new Error(`misuseWeights must sum to 100 (got ${sum}).`));
    }
    next();
});

// ---------- Versioning ----------

// Bump version + append a history entry whenever thresholds or weights
// actually change. _pendingDiff is set by the controller before save().
// TransportDetectionConfigSchema.pre("save", function (this: ITransportDetectionConfig, next) {
//     if (this.isNew) return next();
//     if (this.isModified("thresholds") || this.isModified("misuseWeights")) {
//         this.version += 1;
//         this.history.push({
//             version: this.version,
//             changedBy: this.updatedBy,
//             changedAt: new Date(),
//             diff: this._pendingDiff ?? null,
//         } as IConfigHistoryEntry);
//     }
//     next();
// });

// ---------- Statics ----------

// Every school needs exactly one config doc. This is the only way other
// code should fetch one — it guarantees a doc exists instead of every
// caller having to handle "no config yet" separately.
TransportDetectionConfigSchema.statics.getOrCreateForSchool = async function (
    this: ITransportDetectionConfigModel,
    schoolId: Types.ObjectId | string
): Promise<ITransportDetectionConfig> {
    let config = await this.findOne({ schoolId });
    if (!config) {
        config = await this.create({ schoolId });
    }
    return config;
};

export const TransportDetectionConfigModel = model<
    ITransportDetectionConfig,
    ITransportDetectionConfigModel
>("TransportDetectionConfigModel", TransportDetectionConfigSchema);