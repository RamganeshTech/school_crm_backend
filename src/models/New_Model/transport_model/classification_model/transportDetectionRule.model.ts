import { Schema, model, Types, Model } from 'mongoose';

/**
 * Learned rules — the "🧠 Learned rules" panel in the prototype.
 * A rule is created when a human answers a ClassificationQuestionModel doc
 * and ticks "remember this". Future matching cases are auto-classified
 * using `outcome` instead of raising a new question, but the match is
 * still written to the audit trail (never silent).
 *
 * Kept as its own collection rather than an array inside
 * TransportDetectionConfigModel: rules grow unboundedly (one per learned
 * pattern) while config is a single bounded settings doc per school, and
 * matching needs an indexed query, not an in-app array scan.
 */

export interface IDetectionRuleMatch {
    category?: string; // should line up with ClassificationQuestionModel.category
    busId?: Types.ObjectId;
    routeId?: Types.ObjectId; // GeoFenceModel, not BusRouteModel — see project notes
    dayOfWeek?: number[]; // 0 (Sun) – 6 (Sat)
    geofenceId?: Types.ObjectId;
    pattern?: Record<string, unknown>; // free-form extra match conditions, e.g. { pumpDwellMinMax: [5, 30] }
}

export interface IDetectionRule {
    schoolId: Types.ObjectId;
    description: string; // human-readable summary, e.g. "Guindy+City combo on Saturdays = deliberate"
    match?: IDetectionRuleMatch;
    outcome?: string; // the answer applied automatically when match fires
    createdFromQuestionId?: Types.ObjectId; // ClassificationQuestionModel
    createdBy?: Types.ObjectId; // UserModel who answered + checked "remember this"
    configVersionAtCreation?: number; // optional: TransportDetectionConfigModel.version at the time, for audit only
    hits: number;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
}

interface IDetectionRuleModel extends Model<IDetectionRule> {
    incrementHit(this: IDetectionRuleModel, ruleId: Types.ObjectId): Promise<void>;
}

const DetectionRuleSchema = new Schema<IDetectionRule, IDetectionRuleModel>(
    {
        schoolId: { type: Schema.Types.ObjectId, ref: 'SchoolModel', required: true, index: true },
        description: { type: String, required: true },
        match: {
            category: { type: String, index: true },
            busId: { type: Schema.Types.ObjectId, ref: 'BusModel' },
            routeId: { type: Schema.Types.ObjectId, ref: 'GeoFenceModel' },
            dayOfWeek: [{ type: Number, min: 0, max: 6 }],
            geofenceId: { type: Schema.Types.ObjectId, ref: 'GeoFenceModel' },
            pattern: { type: Schema.Types.Mixed },
        },
        outcome: { type: String },
        createdFromQuestionId: { type: Schema.Types.ObjectId, ref: 'ClassificationQuestionModel' },
        createdBy: { type: Schema.Types.ObjectId, ref: 'UserModel' },
        configVersionAtCreation: { type: Number },
        hits: { type: Number, default: 0 },
        active: { type: Boolean, default: true },
    },
    { timestamps: true }
);

DetectionRuleSchema.statics.incrementHit = async function (
    this: IDetectionRuleModel,
    ruleId: Types.ObjectId
): Promise<void> {
    await this.updateOne({ _id: ruleId }, { $inc: { hits: 1 } });
};

export const DetectionRuleModel = model<IDetectionRule, IDetectionRuleModel>(
    'TransportDetectionRuleModel',
    DetectionRuleSchema
);