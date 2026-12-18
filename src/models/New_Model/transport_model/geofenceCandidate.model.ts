import { Schema, Model, Document, Types, model } from 'mongoose';
import { PointSchema, RoutePathSchema, type IPoint, type IRoutePath } from './geoFence.model.js'; // see export note below

export interface IGeofenceCandidate extends Document {
    schoolId: Types.ObjectId;
    kind: 'point' | 'corridor';
    suggestedName: string,
    location?: IPoint;
    radiusM?: number;
    routePath?: IRoutePath;
    corridorWidthM?: number;
    // signature: string;
    occurrenceCount: number;
    timesAsked: number;

    tripIds: Types.ObjectId[];
    status: 'awaiting_recurrence' | 'pending' | 'approved' | 'rejected';
    classificationId: Types.ObjectId | null;
    resultingGeofenceId: Types.ObjectId | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface IGeofenceCandidateModel extends Model<IGeofenceCandidate> { }

const GeofenceCandidateSchema = new Schema<IGeofenceCandidate, IGeofenceCandidateModel>(
    {
        schoolId: { type: Schema.Types.ObjectId, ref: 'SchoolModel', required: true, index: true },
        kind: { type: String, enum: ['point', 'corridor'], required: true },
        suggestedName: { type: String , default: null},
        location: {
            type: PointSchema,
            required: function (this: IGeofenceCandidate) { return this.kind === 'point'; },
        },
        radiusM: {
            type: Number,
            required: function (this: IGeofenceCandidate) { return this.kind === 'point'; },
        },
        routePath: {
            type: RoutePathSchema,
            required: function (this: IGeofenceCandidate) { return this.kind === 'corridor'; },
        },
        corridorWidthM: {
            type: Number,
            required: function (this: IGeofenceCandidate) { return this.kind === 'corridor'; },
        },
        // signature: { type: String, required: true },
        occurrenceCount: { type: Number, default: 1 },
        timesAsked: { type: Number, default: 0 },

        tripIds: [{ type: Schema.Types.ObjectId, ref: 'DailyTripLogModel' }],
        status: {
            type: String,
            enum: ['awaiting_recurrence', 'pending', 'approved', 'rejected'],
            default: 'awaiting_recurrence',
            index: true,
        },
        classificationId: { type: Schema.Types.ObjectId, ref: 'ClassificationModel', default: null },
        resultingGeofenceId: { type: Schema.Types.ObjectId, ref: 'GeofenceModel', default: null },
    },
    { timestamps: true }
);

// GeofenceCandidateSchema.index({ schoolId: 1, signature: 1 }, { unique: true });

export const GeofenceCandidateModel = model<IGeofenceCandidate, IGeofenceCandidateModel>(
    'GeofenceCandidateModel',
    GeofenceCandidateSchema
);