import mongoose, { Schema, Document } from "mongoose";

export interface IMonthlyUsage extends Document {
  schoolId: string;
  month: string; // "2026-12"

  storage: {
    provider: string;
    uploads: number;
    downloads: number;
    storageBytes: number;
  };

  ai: {
    provider: string;
    calls: number;
    promptTokens: number;
    completionTokens: number;
  };

  compute: {
    provider: string;
    costShare: number;
  };

  database: {
    provider: string;
    costShare: number;
    studentCount: number;
    studentRecordCount: number;
  };
}

const monthlyUsageSchema = new Schema<IMonthlyUsage>(
  {
    schoolId: { type: String, required: true },
    month: { type: String, required: true },
    storage: {
      provider: { type: String, default: "s3" },
      uploads: { type: Number, default: 0 },
      downloads: { type: Number, default: 0 },
      storageBytes: { type: Number, default: 0 },
    },

    ai: {
      provider: { type: String, default: "gemini" },
      calls: { type: Number, default: 0 },
      promptTokens: { type: Number, default: 0 },
      completionTokens: { type: Number, default: 0 },
    },

    compute: {
      provider: { type: String, default: "ec2" },
      costShare: { type: Number, default: 0 },
    },

    database: {
      provider: { type: String, default: "mongodb" },
      costShare: { type: Number, default: 0 },
      studentCount: { type: Number, default: 0 },       // from StudentModel
      studentRecordCount: { type: Number, default: 0 }, // from StudentRecordModel
    },
  },
  { timestamps: true }
);

monthlyUsageSchema.index({ schoolId: 1, month: 1 });

const MonthlyUsage = mongoose.model<IMonthlyUsage>("MonthlyUsageModel", monthlyUsageSchema);
export default MonthlyUsage;