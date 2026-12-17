import { type Response } from "express";
import type { RoleBasedRequest } from "../../../utils/types.js";
import { getMidnightDate } from "../attendance_controller/attendance.controller.js";
import StaffAttendanceModel from "../../../models/New_Model/staffAttendance_model/staffAttendance.model.js";

// export const getMidnightDate = (dateString: string) => {
//     if (!dateString) return new Date();
//     const parts: string[] = dateString.split('-');
//     if (parts.length !== 3) throw new Error("Invalid Date Format. Use YYYY-MM-DD");
//     const year = parseInt(parts[0]!);
//     const month = parseInt(parts[1]!) - 1;
//     const day = parseInt(parts[2]!);
//     return new Date(Date.UTC(year, month, day));
// };

// ==========================================================
// 1. GET MY ATTENDANCE FOR A PARTICULAR DATE
// ==========================================================
export const getMyAttendanceForDate = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { schoolId, date } = req.query as any;
        const userId = req.user?._id!;

        const targetDate = getMidnightDate(date);

        const doc = await StaffAttendanceModel.findOne({ schoolId, date: targetDate });

        const myRecord = doc?.records.find(r => r.userId.toString() === userId.toString()) || null;

        return res.status(200).json({ ok: true, data: myRecord });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error.message });
    }
};

// ==========================================================
// 2. GET MY ATTENDANCE FOR THE CURRENT/GIVEN MONTH
// ==========================================================
export const getMyMonthlyAttendance = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { schoolId, year, month } = req.query as any; // month: 1-12
        const userId = req.user?._id!;

        const start = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
        const end = new Date(Date.UTC(Number(year), Number(month), 1));

        const docs = await StaffAttendanceModel.find({
            schoolId,
            date: { $gte: start, $lt: end }
        }).sort({ date: 1 });

        const myAttendance = docs.map(doc => {
            const myRecord = doc.records.find(r => r.userId.toString() === userId.toString());
            return {
                date: doc.date,
                status: myRecord?.status || "",
                markedAt: myRecord?.markedAt || null
            };
        });

        return res.status(200).json({ ok: true, data: myAttendance });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error.message });
    }
};

// ==========================================================
// 3. MARK / UPDATE MY OWN ATTENDANCE (today only)
// ==========================================================
export const markMyAttendance = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { schoolId, date, status, remark, academicYear } = req.body;
        const userId = req.user?._id!;
        const userName = req.user?.userName; // adjust to your user object's field

        const targetDate = getMidnightDate(date);

        // Lock: can only mark for TODAY, not yesterday/tomorrow
        const todayDate = getMidnightDate(new Date().toISOString().split('T')[0]!);
        if (targetDate.getTime() !== todayDate.getTime()) {
            return res.status(403).json({ ok: false, message: "You can only mark attendance for today" });
        }

        let doc = await StaffAttendanceModel.findOne({ schoolId, date: targetDate });

        if (doc) {
            // Doc already exists (someone else was first) — check if I already marked
            const idx = doc.records.findIndex(r => r.userId.toString() === userId.toString());

            if (idx > -1) {
                return res.status(403).json({ ok: false, message: "Attendance already marked for today. It cannot be changed." });
            }

            doc.records.push({ userId, userName, status, remark: remark || null, markedAt: new Date() } as any);
            await doc.save();
        } else {
            // I'm the first person marking today — I create the document
            doc = await StaffAttendanceModel.create({
                schoolId,
                academicYear,
                date: targetDate,
                records: [{ userId, userName, status, remark: remark || null, markedAt: new Date() }]
            });
        }

        return res.status(200).json({ ok: true, message: "Attendance marked successfully", data: doc });
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error.message });
    }
};

// ==========================================================
// 4. GET ALL STAFF ATTENDANCE FOR A MONTH (higher official view)
// ==========================================================
export const getAllStaffMonthlyAttendance = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { schoolId, year, month } = req.query as any;

        const start = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
        const end = new Date(Date.UTC(Number(year), Number(month), 1));

        const docs = await StaffAttendanceModel.find({
            schoolId,
            date: { $gte: start, $lt: end }
        }).sort({ date: 1 });

        return res.status(200).json({ ok: true, data: docs }); // full records array per day
    } catch (error: any) {
        return res.status(500).json({ ok: false, message: error.message });
    }
};