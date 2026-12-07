import mongoose from "mongoose";
import UserModel, { type IUserRole } from "../../../models/New_Model/UserModel/userModel.model.js";
import type { Request, Response } from "express";
import { BusAssignmentModel } from "../../../models/New_Model/transport_model/busAssignment.model.js";
import { resolveEffectiveBusesForUsers, type EffectiveBusAssignment } from "../transport_controller/busAssignmentResolver.js";

export const getUsersBySchool = async (req: Request, res: Response): Promise<any> => {
    try {
        // 1. Get School ID
        // If the user is logged in (Principal/Admin), use their schoolId.
        // If a Platform Admin is querying, they might pass it in query params.
        const schoolId = req.params.schoolId!

        const role = req.params.role as IUserRole | "all"

        const allowedRoles: IUserRole[] = ["correspondent", "teacher", "principal", "viceprincipal", "administrator", "parent", "accountant", "driver"]
        // if (role === "all") {

        //     if (!allowedRoles.includes(role)) {
        //         return res.status(400).json({ ok: false, message: `role not allowed, only ${allowedRoles.join(", ")} are allowed` });
        //     }
        // }


        if (!schoolId) {
            return res.status(400).json({ ok: false, message: "School ID is required" });
        }

        if (!mongoose.Types.ObjectId.isValid(schoolId as string)) {
            return res.status(400).json({ ok: false, message: "Invalid School ID format" });
        }

        // 2. Build the Query Object


        if (role === "all") {
            // LOGIC: If "all", find users whose role matches ANY of the allowed roles
            // We use case-insensitive Regex for every role in the list to be safe
            //   const regexRoles = allowedRoles.map(r => new RegExp(`^${r}$`, "i"));

            const users = await UserModel.find({
                schoolId: schoolId,
            })
                .select("-password -__v") // Exclude password and internal version key
                .populate({
                    path: "assignments.classId", // 1. Populate Class
                    select: "name _id"           // Only get Name and ID
                })
                .populate({
                    path: "assignments.sectionId", // 2. Populate Section
                    select: "name _id"             // Only get Name and ID
                })
                .sort({ userName: 1 });   // Sort alphabetically by name


            // after `.sort({ userName: 1 })` and before the return, for both branches (role === "all" and the specific-role branch):
            const drivers = users.filter((u) => u.role === "driver");
            let effectiveByUserId = new Map<string, EffectiveBusAssignment>();
            if (drivers.length) {
                effectiveByUserId = await resolveEffectiveBusesForUsers(
                    new mongoose.Types.ObjectId(schoolId as string),
                    drivers.map((d) => ({ _id: d._id as mongoose.Types.ObjectId, busId: d.busId as mongoose.Types.ObjectId | null }))
                );
            }

            const data = users.map((u) => {
                if (u.role !== "driver") return u;
                const effective = effectiveByUserId.get(String(u._id));
                return {
                    ...u.toObject(),
                    busId: effective ? effective.busId : u.busId, // today's actual bus
                    assignmentType: effective?.assignmentType ?? (u.busId ? "default" : "unassigned"),
                };
            });

            return res.status(200).json({ ok: true, count: data.length, data });


            // return res.status(200).json({
            //     ok: true,
            //     count: users.length,
            //     data: users,
            // });


        }



        if (!allowedRoles.includes(role)) {
            return res.status(400).json({ ok: false, message: `role not allowed, only ${allowedRoles.join(", ")} and "all" are allowed` });
        }

        // 2. Query
        const users = await UserModel.find({
            schoolId: schoolId,
            role: role,
        })
            .select("-password -__v") // Exclude password and internal version key
            .populate({
                path: "assignments.classId", // 1. Populate Class
                select: "name _id"           // Only get Name and ID
            })
            .populate({
                path: "assignments.sectionId", // 2. Populate Section
                select: "name _id"             // Only get Name and ID
            })
            .sort({ userName: 1 });   // Sort alphabetically by name

        // after `.sort({ userName: 1 })` and before the return, for both branches (role === "all" and the specific-role branch):
        const drivers = users.filter((u) => u.role === "driver");
        let effectiveByUserId = new Map<string, EffectiveBusAssignment>();
        if (drivers.length) {
            effectiveByUserId = await resolveEffectiveBusesForUsers(
                new mongoose.Types.ObjectId(schoolId as string),
                drivers.map((d) => ({ _id: d._id as mongoose.Types.ObjectId, busId: d.busId as mongoose.Types.ObjectId | null }))
            );
        }

        const data = users.map((u) => {
            if (u.role !== "driver") return u;
            const effective = effectiveByUserId.get(String(u._id));
            return {
                ...u.toObject(),
                busId: effective ? effective.busId : u.busId, // today's actual bus
                assignmentType: effective?.assignmentType ?? (u.busId ? "default" : "unassigned"),
            };
        });

        return res.status(200).json({ ok: true, count: data.length, data });

        // return res.status(200).json({
        //     ok: true,
        //     count: users.length,
        //     data: users,
        // });

    } catch (error: any) {
        console.error("Get users Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};



export const getSingleUser = async (req: Request, res: Response): Promise<any> => {
    try {
        // 1. Get School ID
        // If the user is logged in (Principal/Admin), use their schoolId.
        // If a Platform Admin is querying, they might pass it in query params.
        const userId = req.params.userId



        if (!userId) {
            return res.status(400).json({ ok: false, message: "user ID is required" });
        }


        // 2. Query
        const user = await UserModel.findById(userId)
            .select("-password -__v") // Exclude password and internal version key
            .populate({ path: "schoolId", select: "_id name currentAcademicYear address phoneNo logo" })
            .populate({
                path: "assignments.classId", // 1. Populate Class
                select: "name _id"           // Only get Name and ID
            })
            .populate({
                path: "assignments.sectionId", // 2. Populate Section
                select: "name _id"             // Only get Name and ID
            })
            .populate({
                path: "busId", // 2. Populate Section
                select: "registrationNo _id"             // Only get Name and ID
            })
            .populate({
                path: "studentId",
                populate: [
                    {
                        path: "currentClassId",
                        select: "name _id", // adjust fields based on your Class model
                    },
                    {
                        path: "currentSectionId",
                        select: "name _id", // adjust fields based on your Section model
                    },
                ],
            });



        // let todaysAssignment = null;
        // if (user?.role === "driver") {
        //     const now = new Date();
        //     todaysAssignment = await BusAssignmentModel.findOne({
        //         schoolId: user.schoolId,
        //         userId: user._id,
        //         status: "active",
        //         validFrom: { $lte: now },
        //         validTo: { $gte: now },
        //     }).populate("busId", "registrationNo busNumber _id");
        // }


        let todaysBusAssignment = null;
        let currentBusId = user?.busId ?? null; // falls back to default if nothing's overridden
        let assignmentType: "default" | "self_switch" | "substitute" | "unassigned" =
            user?.busId ? "default" : "unassigned";

        if (user?.role === "driver") {
            const now = new Date();
            todaysBusAssignment = await BusAssignmentModel.findOne({
                schoolId: user.schoolId,
                userId: user._id,
                status: "active",
                validFrom: { $lte: now },
                validTo: { $gte: now },
            }).populate("busId", "registrationNo busNumber _id");

            if (todaysBusAssignment) {
                currentBusId = todaysBusAssignment.busId; // override wins — today's actual bus
                assignmentType = todaysBusAssignment.type;
            }
        }

        return res.status(200).json({
            ok: true,
            data: {
                ...user?.toObject(),
                busId: user?.busId ?? null,   // default/roster bus — unchanged meaning
                currentBusId,                 // today's actual bus — same shape as busId, use this for display
                assignmentType,                // "default" | "self_switch" | "substitute" | "unassigned"
                todaysBusAssignment,           // raw override row — has validTo/reason if you need them
            },
        });



        // return res.status(200).json({
        //     ok: true,
        //     // data: user,
        //     data: {
        //         ...user?.toObject(),
        //         todaysAssignment, // null = driving their default bus; otherwise self_switch/substitute override
        //     },
        // });

    } catch (error: any) {
        console.error("Get user Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};
