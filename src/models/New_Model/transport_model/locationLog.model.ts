import { Schema, model, Document, Types } from "mongoose";

export interface ILocationLog extends Document {
    tripId: Types.ObjectId;
    busId: Types.ObjectId;
    lat: number;
    lng: number;
    speed: number;
    accuracy: number;
    timestamp: Date;
    usedForDistance: boolean; // false if it was discarded as noise/bad fix
}

const locationLogSchema = new Schema<ILocationLog>({
    tripId: { type: Schema.Types.ObjectId, ref: "DailyTripLogModel", required: true },
    busId: { type: Schema.Types.ObjectId, ref: "BusModel", required: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    speed: { type: Number, default: null },
    accuracy: { type: Number, default: null },
    timestamp: { type: Date, required: true },
    usedForDistance: { type: Boolean, default: true },
});

locationLogSchema.index({ tripId: 1, timestamp: 1 });

export const LocationLogModel = model<ILocationLog>("LocationLogModel", locationLogSchema);