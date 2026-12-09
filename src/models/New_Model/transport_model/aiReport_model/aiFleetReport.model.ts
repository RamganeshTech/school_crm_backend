

// models/New_Model/transport_model/FleetReport.model.ts
import { Schema, model, Types, Model } from 'mongoose';
import type { DateRangeType } from '../../../../controllers/New_Controllers/transport_controller/trasnportUtils.js';

export interface IFleetReportHeadline {
    totalGpsKm: number;
    totalTrips: number;
    totalDriverEnteredKm: number | null;
    comparisonSampleTrips: number;
    discrepancyPct: number | null;
    routeAdherencePct: number | null; // mirrors whatever Fleet Intelligence computes elsewhere — see note below
    anomalies: { total: number; open: number; resolved: number; escalated: number };
}

export interface IFleetReportWatchlistEntry {
    busId: string;
    busNumber: string | null;
    registrationNo: string | null;
    driverNames: string;
    trips: number;
    kmplGps: number | null;
    kmplOdometer: number | null;
    gapPct: number | null;
    flagged: boolean;
    risk: number;
}

export interface IFleetReportFuelRow {
    busId: string;
    registrationNo: string | null;
    kmplActual: number | null;
    kmplBaseline: number | null;
    gapPct: number | null;
}

export interface IFleetReportLearnedRule {
    ruleId: Types.ObjectId;
    description: string;
    hits: number;
    createdInRange: boolean;
}

export interface IFleetReportSections {
    headline: string;
    attention: string;
    fuelNarrative: string;
    attendance: string;
    serviceFuel: string;
    learned: string;
    recommendations: string[];
}

export interface IFleetReport {
    schoolId: Types.ObjectId;
    rangeType: DateRangeType;
    startDate: Date;
    endDate: Date;
    generatedAt: Date;
    generatedBy: 'manual' | 'scheduled';
    requestedBy?: Types.ObjectId;
    sources: { trips: number; fuelLogs: number; gpsPings: number; openQuestions: number };
    headline: IFleetReportHeadline;
    watchlistTop: IFleetReportWatchlistEntry[];
    fuelTable: IFleetReportFuelRow[];
    learnedRules: IFleetReportLearnedRule[];
    narrative: IFleetReportSections;
    aiGenerated: boolean;
    createdAt: Date;
    updatedAt: Date;
}

interface IFleetReportModel extends Model<IFleetReport> {
    latestForRange(
        this: IFleetReportModel,
        schoolId: Types.ObjectId,
        rangeType: DateRangeType,
        startDate: Date,
        endDate: Date
    ): Promise<IFleetReport | null>;
}

const HeadlineSchema = new Schema<IFleetReportHeadline>(
    {
        totalGpsKm: { type: Number, required: true },
        totalTrips: { type: Number, required: true },
        totalDriverEnteredKm: { type: Number, default: null },
        comparisonSampleTrips: { type: Number, default: 0 },
        discrepancyPct: { type: Number, default: null },
        routeAdherencePct: { type: Number, default: null },
        anomalies: {
            total: { type: Number, default: 0 },
            open: { type: Number, default: 0 },
            resolved: { type: Number, default: 0 },
            escalated: { type: Number, default: 0 },
        },
    },
    { _id: false }
);

const WatchlistEntrySchema = new Schema<IFleetReportWatchlistEntry>(
    {
        busId: { type: String, required: true },
        busNumber: { type: String, default: null },
        registrationNo: { type: String, default: null },
        driverNames: { type: String, default: '—' },
        trips: { type: Number, default: 0 },
        kmplGps: { type: Number, default: null },
        kmplOdometer: { type: Number, default: null },
        gapPct: { type: Number, default: null },
        flagged: { type: Boolean, default: false },
        risk: { type: Number, default: 0 },
    },
    { _id: false }
);

const FuelRowSchema = new Schema<IFleetReportFuelRow>(
    {
        busId: { type: String, required: true },
        registrationNo: { type: String, default: null },
        kmplActual: { type: Number, default: null },
        kmplBaseline: { type: Number, default: null },
        gapPct: { type: Number, default: null },
    },
    { _id: false }
);

const LearnedRuleSchema = new Schema<IFleetReportLearnedRule>(
    {
        ruleId: { type: Schema.Types.ObjectId, ref: 'TransportDetectionRuleModel', required: true },
        description: { type: String, required: true },
        hits: { type: Number, default: 0 },
        createdInRange: { type: Boolean, default: true },
    },
    { _id: false }
);

const NarrativeSchema = new Schema<IFleetReportSections>(
    {
        headline: { type: String, required: true },
        attention: { type: String, required: true },
        fuelNarrative: { type: String, required: true },
        attendance: { type: String, required: true },
        serviceFuel: { type: String, required: true },
        learned: { type: String, required: true },
        recommendations: { type: [String], default: [] },
    },
    { _id: false }
);

const FleetReportSchema = new Schema<IFleetReport, IFleetReportModel>(
    {
        schoolId: { type: Schema.Types.ObjectId, ref: 'SchoolModel', required: true, index: true },
        rangeType: { type: String, enum: ['today', 'week', 'month', 'year', 'custom'], required: true },
        startDate: { type: Date, required: true },
        endDate: { type: Date, required: true },
        generatedAt: { type: Date, default: Date.now },
        generatedBy: { type: String, enum: ['manual', 'scheduled'], default: 'manual' },
        requestedBy: { type: Schema.Types.ObjectId, ref: 'UserModel' },
        sources: {
            trips: { type: Number, default: 0 },
            fuelLogs: { type: Number, default: 0 },
            gpsPings: { type: Number, default: 0 },
            openQuestions: { type: Number, default: 0 },
        },
        headline: { type: HeadlineSchema, required: true },
        watchlistTop: { type: [WatchlistEntrySchema], default: [] },
        fuelTable: { type: [FuelRowSchema], default: [] },
        learnedRules: { type: [LearnedRuleSchema], default: [] },
        narrative: { type: NarrativeSchema, required: true },
        aiGenerated: { type: Boolean, default: true },
    },
    { timestamps: true }
);

FleetReportSchema.index({ schoolId: 1, rangeType: 1, startDate: 1, endDate: 1 });

FleetReportSchema.statics.latestForRange = async function (
    this: IFleetReportModel,
    schoolId: Types.ObjectId,
    rangeType: DateRangeType,
    startDate: Date,
    endDate: Date
): Promise<IFleetReport | null> {
    return this.findOne({ schoolId, rangeType, startDate, endDate }).sort({ generatedAt: -1 });
};

export const FleetReportModel = model<IFleetReport, IFleetReportModel>('FleetReportModel', FleetReportSchema);