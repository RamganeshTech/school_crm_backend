// import ClassModel from "../models/ClassModel.js"; // adjust path
import mongoose from "mongoose";
// import ClassModel from "../../../../Models/New_Model/SchoolModel/classModel.model";
// import UserModel from "../../../../Models/New_Model/UserModel/userModel.model";
// import UserModel from "../../../../Models/New_Model/UserModel/userModel.model.js";
import ClassModel from "../../../../models/New_Model/SchoolModel/classModel.model.js";
// import { archiveData } from "../../deleteArchieve_controller/deleteArchieve.controller.js";
// import { createAuditLog } from "../../audit_controllers/audit.controllers.js";
import type { RoleBasedRequest } from "../../../../utils/types.js";
import type { Response } from "express";
import { createAuditLog } from "../../audit_controllers/audit.controllers.js";
import { archiveData } from "../../deleteArchieve_controller/deleteArchieve.controller.js";
import { REDIS_KEYS } from "../../../../constants/constant.js";
import redisClient from "../../../../config/redisConfig.js";
import SectionModel from "../../../../models/New_Model/SchoolModel/section.model.js";
import ExcelJS from 'exceljs';

// ============================
// GET CLASSES
// ============================
export const getClasses = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { schoolId } = req.params;
        const cacheKey = REDIS_KEYS.schoolClasses(schoolId);

        // 1. ATTEMPT CACHE READ
        try {
            const cachedData = await redisClient.get(cacheKey);
            if (cachedData) {
                // Cache Hit! Return instantly.
                return res.status(200).json({ ok: true, data: JSON.parse(cachedData) , message:"retrived from cache"});
            }
        } catch (redisError) {
            console.error("Redis Get Error (Classes):", redisError);
            // 🚨 Do not return here! If Redis fails, gracefully fall back to MongoDB
        }

        const classes = await ClassModel.find({ schoolId }).populate("classTeacherId", "userName email")
            .sort({ order: 1 }).lean() // IMPORTANT: Sort by order (LKG, UKG, 1, 2...)

        // 3. UPDATE CACHE
        try {
            // Cache for 1 hour (3600 seconds)
            await redisClient.setex(cacheKey, 3600, JSON.stringify(classes));
        } catch (redisError) {
            console.error("Redis Set Error (Classes):", redisError);
        }

        return res.status(200).json({ ok: true, data: classes });
    } catch (error: any) {
        console.error(error);
        return res.status(500).json({ ok: false, message: "Internal server error" });
    }
};

// ============================
// CREATE CLASS
// ============================
export const createClass = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { name, order = 0, hasSections = false } = req.body;
        const { schoolId } = req.params

        // Auto-detect schoolId from logged-in user (Best Practice)
        // const schoolId = req.user?.schoolId || req.body.schoolId;


        if (!schoolId || !name) {
            return res.status(400).json({ ok: false, message: "schoolId and name are required" });
        }

        if (order && typeof order !== "number") {
            return res.status(400).json({
                ok: false,
                message: "Order must be a number"
            });
        }

        // 2. Duplicate Check
        // Case-insensitive check (e.g., "Grade 1" vs "grade 1")
        const existing = await ClassModel.findOne({
            schoolId,
            name: { $regex: new RegExp(`^${name}$`, "i") }
        });

        if (existing) {
            return res.status(400).json({ ok: false, message: "Class name already exists for this school" });
        }

        // 3. Teacher Validation (If assigning one)

        const newClass = await ClassModel.create({
            schoolId,
            name,
            order,
            hasSections, // If true, teacher is ignored
            classTeacherId: [] // If hasSections is true, this remains null
        });

        // 🌟 INVALIDATE CACHE
        try {
            await redisClient.del(REDIS_KEYS.schoolClasses(schoolId));
        } catch (redisError) {
            console.error("Redis Del Error (Create Class):", redisError);
        }

        await createAuditLog(req, {
            action: "create",
            module: "class",
            targetId: newClass?._id,
            description: `class created (${newClass._id})`,
            status: "success"
        });

        return res.status(201).json({ ok: true, data: newClass });
    } catch (error: any) {
        console.error(error);
        return res.status(500).json({ ok: false, error: error?.message, message: "Internal server error" });
    }
};

// ============================
// UPDATE CLASS
// ============================
export const updateClass = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { id } = req.params;
        const { name, order, hasSections } = req.body;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ ok: false, message: "Invalid class ID" });
        }

        const classDoc = await ClassModel.findById(id);
        if (!classDoc) {
            return res.status(404).json({ ok: false, message: "Class not found" });
        }

        // Check for duplicate class name if name is being updated
        if (name && name !== classDoc.name) {
            const existing = await ClassModel.findOne({
                schoolId: classDoc.schoolId,
                name: { $regex: new RegExp(`^${name}$`, "i") },
                _id: { $ne: id } // Exclude current doc
            });
            if (existing) {
                return res.status(400).json({ ok: false, message: "Class name already exists for this school" });
            }
            classDoc.name = name;
        }

        // Update fields
        // if (name) classDoc.name = name;
        if (order !== undefined) classDoc.order = order;
        if (hasSections !== undefined) classDoc.hasSections = hasSections;
        // if (classTeacherId !== undefined) classDoc.classTeacherId = classTeacherId;


        await classDoc.save();

        // 🌟 INVALIDATE CACHE 
        // Note: We use classDoc.schoolId because it's not in the request body/params
        try {
            await redisClient.del(REDIS_KEYS.schoolClasses(classDoc.schoolId.toString()));
        } catch (redisError) {
            console.error("Redis Del Error (Update Class):", redisError);
        }

        await createAuditLog(req, {
            action: "edit",
            module: "class",
            targetId: id,
            description: `class updated (${id})`,
            status: "success"
        });

        return res.status(200).json({ ok: true, data: classDoc });
    } catch (error: any) {
        console.error(error);
        return res.status(500).json({ ok: false, message: "Internal server error" });
    }
};

// ============================
// DELETE CLASS
// ============================
export const deleteClass = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ ok: false, message: "Invalid class ID" });
        }

        // TODO: FUTURE SAFETY CHECK
        // Check if any Sections exist for this class. If so, BLOCK delete.
        // const sections = await SectionModel.findOne({ classId: id });
        // if (sections) return res.status(400).json({ message: "Delete sections first" });

        const deleted = await ClassModel.findByIdAndDelete(id);
        if (!deleted) {
            return res.status(404).json({ ok: false, message: "Class not found" });
        }

        // 🌟 INVALIDATE CACHE
        try {
            await redisClient.del(REDIS_KEYS.schoolClasses(deleted.schoolId.toString()));
        } catch (redisError) {
            console.error("Redis Del Error (Delete Class):", redisError);
        }

        await archiveData({
            schoolId: deleted.schoolId,
            category: "class",
            originalId: deleted._id,
            deletedData: deleted.toObject(), // Convert Mongoose doc to plain object
            deletedBy: req.user!._id || null,
            reason: "class deleted", // Optional reason from body
        });

        await createAuditLog(req, {
            action: "delete",
            module: "class",
            targetId: id,
            description: `class deleted (${id})`,
            status: "success"
        });



        return res.status(200).json({ ok: true, message: "Class deleted successfully" });
    } catch (error: any) {
        console.error(error);
        return res.status(500).json({ ok: false, message: "Internal server error" });
    }
};




// ============================
// EXPORT CLASSES & SECTIONS
// ============================
export const exportClassesAndSections = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { schoolId } = req.params; // matches route "/export/:id"

        if (!schoolId || !mongoose.Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ ok: false, message: "Valid schoolId is required" });
        }

        const schoolObjectId = new mongoose.Types.ObjectId(schoolId);

        // 1. Fetch all classes sorted by order, then name
        const classes = await ClassModel.find({ schoolId: schoolObjectId })
            .sort({ order: 1, name: 1 })
            .lean();

        if (!classes || classes.length === 0) {
            return res.status(404).json({ ok: false, message: "No classes found to export for this school" });
        }

        const classIds = classes.map((c) => c._id);

        // 2. Fetch all sections belonging to these classes
        const sections = await SectionModel.find({
            schoolId: schoolObjectId,
            classId: { $in: classIds }
        })
            .sort({ name: 1 })
            .lean();

        // 3. Group sections under their respective classId
        const sectionMap = new Map<string, typeof sections>();
        for (const section of sections) {
            const cIdStr = section.classId?.toString();
            if (!cIdStr) continue;
            if (!sectionMap.has(cIdStr)) {
                sectionMap.set(cIdStr, []);
            }
            sectionMap.get(cIdStr)!.push(section);
        }

        // 4. Build Excel Workbook
        const workbook = new ExcelJS.Workbook();
        workbook.creator = "School Management System";
        workbook.created = new Date();

        const worksheet = workbook.addWorksheet("Classes & Sections");

        // Define columns including all target fields
        worksheet.columns = [
            { header: "Class Name", key: "className", width: 22 },
            { header: "Order", key: "order", width: 12 },
            { header: "Has Sections", key: "hasSections", width: 15 },
            { header: "Section Name", key: "sectionName", width: 18 },
            { header: "Room Number", key: "roomNumber", width: 16 },
            { header: "Capacity", key: "capacity", width: 14 }
        ];

        // Style Header Row
        const headerRow = worksheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
        headerRow.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF1E3A8A" }
        };
        headerRow.alignment = { vertical: "middle", horizontal: "center" };
        headerRow.height = 28;

        // 5. Populate Rows
        for (const cls of classes) {
            const classSections = sectionMap.get(cls._id.toString()) || [];

            if (cls.hasSections && classSections.length > 0) {
                // One row per section with full class & section details
                for (const sec of classSections) {
                    worksheet.addRow({
                        className: cls.name,
                        order: cls.order !== undefined && cls.order !== null ? Number(cls.order) : 0,
                        hasSections: "YES",
                        sectionName: sec.name || "",
                        roomNumber: sec.roomNumber || "",
                        capacity: sec.capacity !== null && sec.capacity !== undefined ? Number(sec.capacity) : ""
                    });
                }
            } else {
                // Standalone class (no sections or empty sections list)
                worksheet.addRow({
                    className: cls.name,
                    order: cls.order !== undefined && cls.order !== null ? Number(cls.order) : 0,
                    hasSections: cls.hasSections ? "YES" : "NO",
                    sectionName: "",
                    roomNumber: "",
                    capacity: ""
                });
            }
        }

        // 6. Cell Alignment & Formatting
        worksheet.eachRow((row, rowNumber) => {
            if (rowNumber !== 1) {
                row.height = 20;
                row.alignment = { vertical: "middle", horizontal: "left" };
                row.getCell("order").alignment = { vertical: "middle", horizontal: "center" };
                row.getCell("hasSections").alignment = { vertical: "middle", horizontal: "center" };
                row.getCell("capacity").alignment = { vertical: "middle", horizontal: "center" };
            }
        });

        // 7. Stream file download to client
        const fileName = `Classes_and_Sections_${Date.now()}.xlsx`;
        res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);

        await workbook.xlsx.write(res);
        return res.end();
    } catch (error: any) {
        console.error("Export Classes & Sections Error:", error);
        return res.status(500).json({
            ok: false,
            error: error?.message,
            message: "Internal server error during Excel export"
        });
    }
};