import mongoose, { Schema, Document, Types } from "mongoose";

// 1. Individual Staff Record Interface
export interface IStaffAttendanceRecord {
    userId: Types.ObjectId;
    userName?: string;       // cache name for faster reporting
    status: "present" | "absent" | "late" | "half-day" | "";
    markedAt: Date;          // exact time this staff member entered it
    remark?: string | null;
}

// 2. Main Staff Attendance Document Interface
export interface IStaffAttendance extends Document {
    schoolId: Types.ObjectId;
    academicYear?: string;
    date: Date;
    records: IStaffAttendanceRecord[];
    createdAt: Date;
    updatedAt: Date;
}

// Sub-schema for individual staff status
const staffRecordSchema = new Schema<IStaffAttendanceRecord>({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "UserModel", required: true },
    userName: { type: String },
    status: {
        type: String,
        enum: ["present", "absent", "late", "half-day", ""],
        required: true
    },
    markedAt: { type: Date, default: () => new Date() },
    remark: { type: String, default: null }
}, { _id: true });

const StaffAttendanceSchema = new Schema<IStaffAttendance>({
    schoolId: { type: mongoose.Schema.Types.ObjectId, ref: "SchoolModel", required: true },

    academicYear: { type: String,  }, // "2025-2026"

    // The "Register" Date (Normalized to Midnight)
    date: { type: Date, required: true },

    // The Attendance List — one entry per staff member who marked for this day
    records: [staffRecordSchema]

}, { timestamps: true });

StaffAttendanceSchema.index({ schoolId: 1, date: 1  });

const StaffAttendanceModel = mongoose.model<IStaffAttendance>('StaffAttendanceModel', StaffAttendanceSchema);
export default StaffAttendanceModel;