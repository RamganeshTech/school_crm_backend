import { Schema, model, Types, Model } from 'mongoose';
import type { IUserRole } from '../../UserModel/userModel.model.js';

/**
 * Classifications module
 * ------------------------------------------------------------------
 * Mirrors the "Clarification Inbox" from the prototype HTML (💬 tab):
 * the system raises a question instead of deciding, a human answers
 * it, the answer corrects the record, and can optionally become a
 * learned rule (see TransportDetectionRule.model.ts).
 */

export type ClassificationSeverity = 'low' | 'medium' | 'high';
export type ClassificationStatus = 'open' | 'resolved' | 'escalated' | 'voided';
export type ClassificationRole = Extract<IUserRole, "correspondent" | "principal" | "viceprincipal" | "administrator" | null>
export type ClassificationRefModel =
    | 'DailyTripLogModel'
    | 'FuelLogModel'
    | 'AssignmentModel'
    | 'GateCheckModel'
    | 'GeofenceCandidateModel';

/** One scored signal that fed the misuse/anomaly score (e.g. "bus tracker vs phone mismatch"). */
export interface IEvidenceSignal {
    label: string; // "Bus tracker vs phone mismatch"
    weight: number; // max points this signal can contribute (from TransportDetectionConfigModel weights)
    score: number; // points actually scored for this trip/event
    detail: string; // human-readable line, shown verbatim in the Evidence list (AI-drafted, editable)
}

/** An answer choice. Has its own _id so an answer can reference exactly which
 * option was picked, even if the option text is edited later. */
export interface IQuestionOption {
    _id: Types.ObjectId;
    text: string;
}

/** Used only when one question resolves several trips at once (e.g. Q-1045 in the prototype). */
export interface IPerTripAnswer {
    tripId: Types.ObjectId;
    assignedDriverId: Types.ObjectId;
}

/** Denormalized copy of the chosen option — same { _id, text } shape as
 * IQuestionOption, so the audit trail still reads correctly even if the
 * options array is edited after the fact. */
export interface ISelectedOption {
    _id: Types.ObjectId; // matches the _id of the chosen entry in options[]
    text: string;
}

export interface IClassificationAnswer {
    selectedOption?: ISelectedOption;
    selectedType?: ISelectedOption | undefined;
    note?: string;
    answeredBy?: Types.ObjectId; // UserModel
    answeredByRole?: ClassificationRole;
    answeredAt?: Date;
    perTrip?: IPerTripAnswer[]; // only set when perTripBreakdown is true
    rememberAsRule?: boolean;
}

export interface IClassificationQuestion {
    schoolId: Types.ObjectId;
    category?: string; // 'bus_phone_mismatch' | 'break_overrun' | 'duplicate_trip'
    // | 'fuel_mismatch' | 'odometer_gap' | 'gate_mismatch' | ...
    severity?: ClassificationSeverity;
    routedRole?: ClassificationRole[];
    refModel?: ClassificationRefModel;
    refId?: Types.ObjectId; // the trip / fuel log / assignment this question is about
    secondaryRefIds?: Types.ObjectId[]; // e.g. the other trip in a duplicate-trip pair
    title: string; // the question text shown to the user (AI-drafted, admin-editable)
    evidence?: IEvidenceSignal[];
    options?: IQuestionOption[];
    type?: { text: string }[];
    perTripBreakdown?: boolean;
    misuseScore?: number;
    status?: ClassificationStatus;
    answer?: IClassificationAnswer;
    escalatedAt?: Date; // set by the 24h-unanswered job
    ruleId?: Types.ObjectId; // set once this question's answer is promoted to, or auto-resolved by, a rule
    generatedBy?: 'system' | 'ai';
    createdAt: Date;
    updatedAt: Date;
}

interface IClassificationQuestionModel extends Model<IClassificationQuestion> {
    openCountForRole(
        this: IClassificationQuestionModel,
        schoolId: Types.ObjectId,
        role: ClassificationRole
    ): Promise<number>;
}

const QuestionOptionSchema = new Schema<IQuestionOption>(
    {
        text: { type: String, required: true }, // an option with no text isn't usable
    },
    { _id: true }
);

const EvidenceSignalSchema = new Schema<IEvidenceSignal>(
    {
        label: { type: String },
        weight: { type: Number },
        score: { type: Number },
        detail: { type: String },
    },
    { _id: false }
);

const SelectedOptionSchema = new Schema<ISelectedOption>(
    {
        _id: { type: Schema.Types.ObjectId },
        text: { type: String },
    },
    { _id: true }
);

const ClassificationAnswerSchema = new Schema<IClassificationAnswer>(
    {
        selectedOption: { type: SelectedOptionSchema },
        selectedType: { type: SelectedOptionSchema },
        note: { type: String },
        answeredBy: { type: Schema.Types.ObjectId, ref: 'UserModel' },
        answeredByRole: { type: String, enum: ['admin', 'principal', 'correspondent'] },
        answeredAt: { type: Date },
        perTrip: [
            {
                tripId: { type: Schema.Types.ObjectId, ref: 'DailyTripLogModel' },
                assignedDriverId: { type: Schema.Types.ObjectId, ref: 'DriverModel' },
            },
        ],
        rememberAsRule: { type: Boolean, default: false },
    },
    { _id: false }
);

interface ITypeClassfications {
    _id: Types.ObjectId
    text: string
}

const typeSchema = new Schema<ITypeClassfications>({
    _id: { type: Schema.Types.ObjectId, auto: true },
    text: { type: String }
}, { _id: true })

const ClassificationQuestionSchema = new Schema<IClassificationQuestion, IClassificationQuestionModel>(
    {
        schoolId: { type: Schema.Types.ObjectId, ref: 'SchoolModel', required: true, index: true },
        category: { type: String, index: true },
        severity: { type: String, enum: ['low', 'medium', 'high'] },
        routedRole: { type: [String], enum: ['administrator', "viceprincipal", 'principal', 'correspondent'], index: true },
        refModel: {
            type: String,
            enum: ['DailyTripLogModel', 'FuelLogModel', 'AssignmentModel', 'GateCheckModel', 'GeofenceCandidateModel'],
        },

        refId: { type: Schema.Types.ObjectId, refPath: 'refModel', index: true },
        secondaryRefIds: [{ type: Schema.Types.ObjectId }],
        title: { type: String, required: true },
        evidence: [EvidenceSignalSchema],
        options: [QuestionOptionSchema],
        type: [typeSchema],
        perTripBreakdown: { type: Boolean, default: false },
        misuseScore: { type: Number, default: 0 },
        status: { type: String, enum: ['open', 'resolved', 'escalated', 'voided'], default: 'open', index: true },
        answer: ClassificationAnswerSchema,
        escalatedAt: { type: Date },
        ruleId: { type: Schema.Types.ObjectId, ref: 'TransportDetectionRuleModel' },
        generatedBy: { type: String, enum: ['system', 'ai'], default: 'system' },
    },
    { timestamps: true }
);

// Correspondent sees everything; admin/principal see only their own routedRole —
// matches the `vis()` filter in the prototype's renderQA().
ClassificationQuestionSchema.statics.openCountForRole = async function (
    this: IClassificationQuestionModel,
    schoolId: Types.ObjectId,
    role: ClassificationRole
): Promise<number> {
    const roleFilter = role === 'correspondent' ? {} : { routedRole: role };
    return this.countDocuments({ schoolId, status: 'open', ...roleFilter });
};

export const ClassificationModel = model<IClassificationQuestion, IClassificationQuestionModel>(
    'ClassificationModel',
    ClassificationQuestionSchema
);