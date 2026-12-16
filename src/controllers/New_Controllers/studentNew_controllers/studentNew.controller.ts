
// ==========================================
// CREATE STUDENT PROFILE

import type { Response } from "express";
import StudentNewModel from "../../../models/New_Model/StudentModel/studentNew.model.js";
import UserModel from "../../../models/New_Model/UserModel/userModel.model.js";
import { uploadFileToS3New } from "../../../utils/s4UploadsNew.js";
import type { RoleBasedRequest } from "../../../utils/types.js";
import { createAuditLog } from "../audit_controllers/audit.controllers.js";
import { archiveData } from "../deleteArchieve_controller/deleteArchieve.controller.js";
import StudentProfileUpdate from "../../../models/New_Model/StudentModel/studentProfileUpdate_model/studentProfileUpdate.model.js";
import mongoose, { Types } from "mongoose";
import ExcelJS from "exceljs";


// 🌟 HELPER: Evaluates the completeness of a student's profile
const evaluateProfileStatus = (studentData: any) => {
    // Fields to ignore when checking for completeness
    const excludedFields = ['gender', 'dob', 'mobileNumber', 'age'];

    let hasEmptyFields = false;
    let hasSomeData = false;

    const checkCompleteness = (dataObj: any) => {
        if (!dataObj) {
            hasEmptyFields = true;
            return;
        }
        for (const [key, value] of Object.entries(dataObj)) {
            if (excludedFields.includes(key)) continue;

            if (value === null || value === undefined || value === "") {
                hasEmptyFields = true; // Found an empty field
            } else {
                hasSomeData = true; // Found at least some data
            }
        }
    };

    checkCompleteness(studentData.mandatory);
    checkCompleteness(studentData.nonMandatory);

    if (!hasSomeData) return "created";
    if (hasEmptyFields) return "profile_pending";
    return "completed";
};


// ==========================================
export const createStudentProfile = async (req: RoleBasedRequest, res: Response) => {
    try {
        const {
            schoolId,
            studentName,
            gender,
            dob,
            mobileNumber,
            newOld,
            //   mandatory, 
            //   nonMandatory 
        } = req.body;

        const file = req.file; // From Multer

        // 1. PARSE NESTED OBJECTS (FormData sends them as strings)
        let mandatoryData: any = {};
        let nonMandatoryData: any = {};

        try {
            if (req.body.mandatory) {
                mandatoryData = JSON.parse(req.body.mandatory);
            }
            if (req.body.nonMandatory) {
                nonMandatoryData = JSON.parse(req.body.nonMandatory);
            }
        } catch (parseError: any) {
            return res.status(400).json({
                ok: false,
                message: "Invalid JSON format for mandatory/nonMandatory fields",
                error: parseError.message
            });
        }

        // 1. Basic Validation
        if (!schoolId) {
            return res.status(400).json({ ok: false, message: "schoolId is required" });
        }
        if (!studentName) {
            return res.status(400).json({ ok: false, message: "studentName is required" });
        }

        // 2. Handle Image Upload (Optional)
        let uploadedImage = null;
        if (file) {
            // const uploadedData = await uploadFileToS3New(file);
            const uploadedData = await uploadFileToS3New({ file: file, schoolId: schoolId! });
            const type = file.mimetype.startsWith("image") ? "image" : "pdf";

            uploadedImage = {
                url: uploadedData.url,
                key: uploadedData.key,
                type: type,
                originalName: file.originalname,
                uploadedAt: new Date()
            };
        }

        // 3. Create Student Instance
        // Note: We do NOT pass srId here. The pre-save hook handles it.
        const newStudent = new StudentNewModel({
            schoolId,
            studentName,
            gender: gender || null,
            dob: dob || null,
            mobileNumber: mobileNumber || null,
            studentImage: uploadedImage,
            newOld: newOld || null,

            // Since these are objects in schema, we pass them directly
            // If frontend sends nothing, they default to empty objects per schema
            // mandatory: mandatoryData || {},
            mandatory: {
                ...mandatoryData, // keep other mandatory fields

                gender: gender || null,
                dob: dob || null,
                mobileNumber: mobileNumber || null,
            },
            nonMandatory: nonMandatoryData || {},

            // Defaulting cache IDs to null initially
            currentClassId: null,
            currentSectionId: null,
            isActive: false
        });


        newStudent.profileStatus = evaluateProfileStatus(newStudent);

        // 4. Save (Triggers Pre-Save Hook for SR-ID)
        await newStudent.save();

        // if (mandatoryData.mobileNumber) {
        //     await UserModel.findOneAndUpdate({ phoneNo: mandatoryData.mobileNumber }, {
        //         $addToSet: { studentId: newStudent._id }
        //     })

        // }

        // =========================================================
        // 6. PARENT LINKING LOGIC
        // =========================================================
        // Check if a mobile number was provided in mandatory details
        const parentMobile = mandatoryData?.mobileNumber;

        if (parentMobile) {
            // console.log("333333333")
            // We use findOneAndUpdate with $addToSet
            // $addToSet: Adds the ID only if it does NOT already exist in the array.
            const updatedParent = await UserModel.findOneAndUpdate(
                {
                    phoneNo: parentMobile,
                    // role: "parent" 
                },
                {
                    $addToSet: { studentId: newStudent._id }
                },
                { new: true } // Returns the updated document (optional, for logging)
            );

            // console.log("444444", updatedParent)


            if (updatedParent) {
                console.log(`[Link Success] Student ${newStudent.srId || newStudent._id} linked to Parent ${updatedParent.userName}`);
            } else {
                console.log(`[Link Info] No existing parent account found for mobile: ${parentMobile}. Link will happen when Parent registers.`);
            }
        }


        await createAuditLog(req, {
            action: "create",
            module: "student",
            targetId: newStudent._id,
            description: `student created (${newStudent._id})`,
            status: "success"
        });

        return res.status(201).json({
            ok: true,
            message: "Student profile created successfully",
            data: newStudent
        });

    } catch (error: any) {
        console.error("Create Student Profile Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};






// ==========================================
// 1. UPDATE STUDENT PROFILE
// ==========================================
export const updateStudent = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { id } = req.params;
        // const updates = req.body;
        let updates = { ...req.body };
        const file = req.file;

        if (file) {
            // const uploadedData = await uploadFileToS3New(file);
            const uploadedData = await  uploadFileToS3New({ file: file, schoolId: req?.user?.schoolId! });

            const type = file.mimetype.startsWith("image") ? "image" : "pdf";

            updates.studentImage = {
                url: uploadedData.url,
                key: uploadedData.key,
                type: type,
                originalName: file.originalname,
                uploadedAt: new Date()
            };
        }

        try {
            if (typeof updates.mandatory === 'string') {
                updates.mandatory = JSON.parse(updates.mandatory);
            }
            if (typeof updates.nonMandatory === 'string') {
                updates.nonMandatory = JSON.parse(updates.nonMandatory);
            }
        } catch (parseError: any) {
            return res.status(400).json({
                ok: false,
                message: "Invalid JSON format for mandatory/nonMandatory fields",
                error: parseError.message
            });
        }


        // Prevent updating Immutable Fields
        if (updates.srId) delete updates.srId;
        if (updates.schoolId) delete updates.schoolId;

        // // Handle Nested Objects (Mandatory/NonMandatory)
        // // If you send partial data (e.g. only fatherName), we need to merge it, 
        // // otherwise Mongoose might overwrite the whole object if not careful.
        // // However, usually with $set and dot notation in frontend (mandatory.fatherName) it works best.
        // // For simplicity here, we assume the frontend sends the structure correctly.

        // const updatedStudent = await StudentNewModel.findByIdAndUpdate(
        //     id,
        //     { $set: updates },
        //     { new: true, runValidators: true }
        // );

        // if (!updatedStudent) {
        //     return res.status(404).json({ ok: false, message: "Student not found" });
        // }



        // 🌟 FETCH EXISTING DOC FIRST — needed to merge nested objects safely
        const existingStudent = await StudentNewModel.findById(id);
        if (!existingStudent) {
            return res.status(404).json({ ok: false, message: "Student not found" });
        }

        // 🌟 MERGE instead of replace, so partial updates don't wipe other fields
        if (updates.mandatory) {
            updates.mandatory = { ...(existingStudent.mandatory || {}), ...updates.mandatory };
        }
        if (updates.nonMandatory) {
            updates.nonMandatory = { ...(existingStudent.nonMandatory || {}), ...updates.nonMandatory };
        }

        // 🌟 Build the post-update shape WITHOUT a second DB round trip, to evaluate status
        const mergedForStatusCheck = {
            mandatory: updates.mandatory ?? existingStudent.mandatory,
            nonMandatory: updates.nonMandatory ?? existingStudent.nonMandatory,
        };
        updates.profileStatus = evaluateProfileStatus(mergedForStatusCheck);

        const updatedStudent = await StudentNewModel.findByIdAndUpdate(
            id,
            { $set: updates },
            { new: true, runValidators: true }
        );

        if (!updatedStudent) {
            return res.status(404).json({ ok: false, message: "Student not found" });
        }


        // Check if a mobile number was provided in mandatory details
        const parentMobile = updates.mandatory?.mobileNumber;

        if (parentMobile) {
            // console.log("5555555555")
            // We use findOneAndUpdate with $addToSet
            // $addToSet: Adds the ID only if it does NOT already exist in the array.
            const updatedParent = await UserModel.findOneAndUpdate(
                {
                    phoneNo: parentMobile,
                    // role: "parent" 
                },
                {
                    $addToSet: { studentId: updatedStudent._id }
                },
                { new: true } // Returns the updated document (optional, for logging)
            );

            // console.log("66666666666", updatedParent)


            if (updatedParent) {
                console.log(`[Link Success] Student ${updatedStudent.srId || updatedStudent._id} linked to Parent ${updatedParent.userName}`);
            } else {
                console.log(`[Link Info] No existing parent account found for mobile: ${parentMobile}. Link will happen when Parent registers.`);
            }
        }

        await createAuditLog(req, {
            action: "edit",
            module: "student",
            targetId: updatedStudent._id,
            description: `student updated (${updatedStudent._id})`,
            status: "success"
        });


        return res.status(200).json({
            ok: true,
            message: "Student updated successfully",
            data: updatedStudent
        });

    } catch (error: any) {
        console.error("Update Student Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};


const processFiles = async (filesArray: any[], schoolId:string) => {
    if (!filesArray || filesArray.length === 0) return [];
    return await Promise.all(
        filesArray.map(async (file) => {
            // const uploadData = await uploadFileToS3New(file);
            const uploadData = await  uploadFileToS3New({ file: file, schoolId: schoolId! });
            const type = file.mimetype.startsWith("image") ? "image" : "pdf";
            return {
                url: uploadData.url,
                key: uploadData.key,
                type: type,
                originalName: file.originalname,
                uploadedAt: new Date()
            };
        })
    );
};


export const uploadStudentFiles = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { studentId } = req.params

        if (!studentId) {
            return res.status(404).json({ ok: false, message: "StudentId not found" });
        }

        const files: any = req.files;

        const uploadedFiles = await processFiles(files, req.user?.schoolId!);


        const updatedStudent = await StudentNewModel.findByIdAndUpdate(
            studentId,
            {
                $push: {
                    documents: { $each: uploadedFiles }
                }
            },
            { new: true, runValidators: true }
        )


        if (!updatedStudent) {
            return res.status(404).json({ ok: false, message: "Student not found" });
        }

        // 🌟 4. FIX: Send back success response to the frontend client
        return res.status(200).json({
            ok: true,
            message: `${uploadedFiles.length} Document(s) attached successfully`,
            data: updatedStudent.documents
        });

    } catch (error: any) {
        console.error("upload file Student Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
}


// backend/src/controllers/student.controller.ts

export const deleteStudentDocument = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { studentId, documentId } = req.params;

        if (!studentId || !documentId) {
            return res.status(400).json({ ok: false, message: "Student ID and Document ID are required" });
        }

        // Optional: If you use Cloudinary/AWS, you should fetch the student first, 
        // find the document's 'publicId', and delete it from your cloud storage here
        // to prevent storage leaks before removing it from MongoDB!

        // Remove the document from the array
        const updatedStudent = await StudentNewModel.findByIdAndUpdate(
            studentId,
            {
                $pull: { documents: { _id: documentId } } // Matches the specific document ID inside the array
            },
            { new: true }
        ).select("-__v");

        if (!updatedStudent) {
            return res.status(404).json({ ok: false, message: "Student record not found" });
        }

        return res.status(200).json({
            ok: true,
            message: "Document deleted successfully",
            data: updatedStudent.documents
        });

    } catch (error: any) {
        console.error("Delete student document error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};

// ==========================================
// 2. DELETE STUDENT PROFILE
// ==========================================
export const deleteStudent = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { id } = req.params;

        const deletedStudent = await StudentNewModel.findByIdAndDelete(id);

        if (!deletedStudent) {
            return res.status(404).json({ ok: false, message: "Student not found" });
        }


        // 2. CALL THE ARCHIVE UTILITY
        await archiveData({
            schoolId: deletedStudent?.schoolId,
            category: "student",
            originalId: deletedStudent._id,
            deletedData: deletedStudent.toObject(), // Convert Mongoose doc to plain object
            deletedBy: req.user!._id || null,
            reason: null, // Optional reason from body
        });


        await createAuditLog(req, {
            action: "delete",
            module: "student",
            targetId: id,
            description: `student deleted (soft delete) (${id})`,
            status: "success"
        });

        // TODO: Ideally, you should also delete related FeeRecords here to clean up.
        // await StudentRecordModel.deleteMany({ studentId: id });

        return res.status(200).json({
            ok: true,
            message: "Student profile deleted successfully"
        });

    } catch (error: any) {
        console.error("Delete Student Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};

// ==========================================
// 3. GET SINGLE STUDENT BY ID
// ==========================================
export const getStudentById = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { id } = req.params;

        const student = await StudentNewModel.findById(id)
            .populate("currentClassId", "name _id")   // Populate Class Name
            .populate("currentSectionId", "name _id") // Populate Section Name
            .populate("busId", "_id registrationNo"); // Populate bus

        if (!student) {
            return res.status(404).json({ ok: false, message: "Student not found" });
        }

        return res.status(200).json({
            ok: true,
            data: student
        });

    } catch (error: any) {
        console.error("Get Student Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};

// ==========================================
// 4. GET ALL STUDENTS (School / Class / Section) + PAGINATION
// ==========================================
export const getAllStudents = async (req: RoleBasedRequest, res: Response) => {
    try {
        const {
            schoolId,
            classId,
            sectionId,
            page = 1,
            limit = 10,
            academicYear,
            search, // Optional search by name/srId

            isActive,
            newOld,
            gender,
            bloodGroup,
            // 🌟 NEW FILTERS ADDED HERE:
            admissionNumber,
            admissionDate,
            rollNumber,
            mobileNumber
        } = req.query;

        if (!schoolId) {
            return res.status(400).json({ ok: false, message: "schoolId is required" });
        }

        if (academicYear) {

        }

        // Build Filter
        const filter: any = { schoolId };

        if (classId) filter.currentClassId = classId;
        if (sectionId) filter.currentSectionId = sectionId;

        // Search Logic (Name OR SR-ID)
        if (search) {
            filter.$or = [
                { studentName: { $regex: search, $options: "i" } },
                { srId: { $regex: search, $options: "i" } }
            ];
        }


        // ... your other demographic filters (isActive, gender, etc.) ...

        // 🌟 2. Non-Mandatory Sub-object Filters
        if (admissionNumber) {
            filter["nonMandatory.admissionNumber"] = { $regex: admissionNumber, $options: "i" };
        }

        if (admissionDate) {
            filter["nonMandatory.admissionDate"] = admissionDate; // Exact date string match (DD/MM/YYYY)
        }

        if (rollNumber) {
            filter["nonMandatory.rollNumber"] = { $regex: rollNumber, $options: "i" };
        }


        // 🌟 ADD THESE MISSING FILTERS HERE:
        if (isActive !== undefined && isActive !== '') {
            filter.isActive = isActive === 'true';
        }

        if (newOld) {
            // Using regex "i" so it matches "new", "New", "OLD", "old" regardless of case
            filter.newOld = { $regex: newOld, $options: "i" };
        }

        if (gender) {
            filter["mandatory.gender"] = gender;
        }

        if (bloodGroup) {
            filter["mandatory.bloodGroup"] = bloodGroup;
        }


        // 🌟 1. Mandatory Sub-object Filters
        if (mobileNumber) {
            filter["mandatory.mobileNumber"] = { $regex: mobileNumber, $options: "i" };
        }

        // Pagination Calculation
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;



        // Execute Query
        const students = await StudentNewModel.find(filter)
            .select("-__v") // Exclude internal version
            .populate("currentClassId", "name")
            .populate("currentSectionId", "name")
            .sort({ createdAt: -1 }) // Newest first
            .skip(skip)
            .limit(limitNum);

        // Get Total Count (for frontend pagination)
        const total = await StudentNewModel.countDocuments(filter);

        return res.status(200).json({
            ok: true,
            data: students,
            pagination: {
                totalItems: total,
                totalPages: Math.ceil(total / limitNum),
                currentPage: pageNum,
                pageSize: limitNum
            }
        });

    } catch (error: any) {
        console.error("Get All Students Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};


export const getAllStudentsWithoutPaginationV1 = async (req: RoleBasedRequest, res: Response) => {
    try {
        const {
            schoolId,
            classId,
            sectionId,
            search // Optional search by name/srId
        } = req.query;

        if (!schoolId) {
            return res.status(400).json({ ok: false, message: "schoolId is required" });
        }

        // Build Filter
        const filter: any = { schoolId };

        if (classId) filter.currentClassId = classId;
        if (sectionId) filter.currentSectionId = sectionId;

        // Search Logic (Name OR SR-ID)
        if (search) {
            filter.$or = [
                { studentName: { $regex: search, $options: "i" } },
                { srId: { $regex: search, $options: "i" } }
            ];
        }


        // Execute Query
        const students = await StudentNewModel.find(filter)
            .select("-__v") // Exclude internal version
            .populate("currentClassId", "name")
            .populate("currentSectionId", "name")
            .sort({ createdAt: -1 }) // Newest first


        return res.status(200).json({
            ok: true,
            data: students,
            message: "fetched studnets"
        });

    } catch (error: any) {
        console.error("Get All Students Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};





export const assignStudentToParent = async (req: RoleBasedRequest, res: Response) => {
    try {


        const { parentId, studentId } = req.body


        // Validate required fields
        if (!parentId) {
            return res.status(400).json({ ok: false, message: "parentId is required" });
        }

        if (!studentId) {
            return res.status(400).json({ ok: false, message: "studentId is required" });

        }



        const studentNew = await StudentNewModel.findByIdAndUpdate(
            studentId,
            { parentId: parentId },
            { new: true } // Returns the updated document (optional, for logging)
        )
        // console.log("5555555555")
        // We use findOneAndUpdate with $addToSet
        // $addToSet: Adds the ID only if it does NOT already exist in the array.
        const updatedParent = await UserModel.findByIdAndUpdate(
            parentId,
            {
                $addToSet: { studentId: studentId }
            },
            { new: true } // Returns the updated document (optional, for logging)
        ).select("-password")

        // 3. Handle "Parent Not Found" Case
        if (!updatedParent) {
            return res.status(404).json({
                ok: false,
                message: "No user found with this parentId."
            });
        }

        await createAuditLog(req, {
            action: "edit",
            module: "user",
            targetId: parentId,
            description: `student assinged to parent user (${parentId})`,
            status: "success"
        });


        res.status(200).json({ ok: true, data: updatedParent, message: `Link Success, Student linked to Parent ${updatedParent.userName}` });
    } catch (error: any) {
        // console.error("assing Students Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });

    }
}

export const removeStudentFromParent = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { parentId, studentId } = req.body;

        // 1. Validate required fields
        if (!parentId) {
            return res.status(400).json({ ok: false, message: "parentId is required" });
        }

        if (!studentId) {
            return res.status(400).json({ ok: false, message: "studentId is required" });
        }

        // 2. Database Operation: REMOVE the ID
        // $pull: Removes all instances of a value from an existing array.
        const updatedParent = await UserModel.findByIdAndUpdate(
            parentId,
            {
                $pull: { studentId: studentId } // <--- THIS IS THE KEY CHANGE
                // $pull: { studentId: new mongoose.Types.ObjectId(studentId) } 

            },
            { new: true } // Returns the updated document
        ).select("-password");

        // 3. Handle "Parent Not Found" Case
        if (!updatedParent) {
            return res.status(404).json({
                ok: false,
                message: "No user found with this mobile number."
            });
        }

        await createAuditLog(req, {
            action: "edit",
            module: "user",
            targetId: parentId,
            description: `student removed from parent user (${parentId})`,
            status: "success"
        });


        // console.log("Student Removed. Updated Parent:", updatedParent);

        return res.status(200).json({
            ok: true,
            data: updatedParent,
            message: `Unlink Success. Student removed from Parent ${updatedParent.userName}`
        });

    } catch (error: any) {
        console.error("Remove Student Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};



// CONTROLLER FOR THE STUDENT UPDATE PROFILE REQUEST BY PARENT

// ==========================================
// 1. SUBMIT UPDATE REQUEST (Parent)
// ==========================================
export const submitProfileUpdateRequest = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { studentId, schoolId, changes, previousValues, section } = req.body;
        const requestedBy = req.user!._id;

        if (!studentId || !schoolId || !changes || Object.keys(changes).length === 0) {
            return res.status(400).json({ ok: false, message: "Missing required fields or empty changes." });
        }

        // let existingRequest = await StudentProfileUpdate.findOne({
        //     studentId,
        //     schoolId,
        //     status: "pending"
        // });

        // if (existingRequest) {
        //     // 🌟 CORRECT MAP SYNTAX: Iterate plain payload objects, mutate database Maps using .set()


        //     // 🌟 2. Ensure the previousValues Map is initialized if it doesn't exist yet
        //     if (!existingRequest.changes) {
        //         existingRequest.changes = new Map();
        //     }

        //     for (const [key, value] of Object.entries(changes)) {
        //         existingRequest.changes.set(key, String(value));
        //     }

        //     // 🌟 2. Ensure the previousValues Map is initialized if it doesn't exist yet
        //     if (!existingRequest.previousValues) {
        //         existingRequest.previousValues = new Map();
        //     }
        //     for (const [key, value] of Object.entries(previousValues || {})) {
        //         existingRequest.previousValues.set(key, String(value));
        //     }


        //     // 🌟 1. Ensure the section Map is initialized if it doesn't exist yet
        //     if (!existingRequest.section) {
        //         existingRequest.section = new Map();
        //     }

        //     for (const [key, value] of Object.entries(section || {})) {
        //         existingRequest.section.set(key, String(value));
        //     }

        //     // Maps automatically track internal modifications; no markModified required.
        //     await existingRequest.save();

        //     return res.status(200).json({
        //         ok: true,
        //         message: "Update request updated and merged successfully.",
        //         data: existingRequest
        //     });
        // }

        // On instantiation, Mongoose automatically transforms plain JSON objects into schema Maps!
        const newRequest = new StudentProfileUpdate({
            studentId,
            schoolId,
            requestedBy,
            changes,
            previousValues,
            section,
            status: "pending"
        });

        await newRequest.save();
        return res.status(201).json({ ok: true, message: "Update request submitted.", data: newRequest });

    } catch (error: any) {
        // console.error("Submit Update Request Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error?.message });
    }
};

// ==========================================
// 2. GET PENDING REQUESTS FOR A STUDENT (Parent)
// ==========================================
export const getPendingRequestsForStudent = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { studentId } = req.query;

        if (!studentId) {
            return res.status(400).json({ ok: false, message: "studentId is required." });
        }

        const requests = await StudentProfileUpdate.find({
            studentId,
            status: "pending"
        }).sort({ createdAt: -1 });

        return res.status(200).json({ ok: true, data: requests });
    } catch (error: any) {
        console.error("Get Student Requests Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error?.message });
    }
};

// ==========================================
// 3. GET ALL PENDING REQUESTS FOR SCHOOL (Admin)
// ==========================================
export const getAllPendingRequests = async (req: RoleBasedRequest, res: Response) => {
    try {
        const schoolId = req.query.schoolId || req.user?.schoolId;
        const status = req.query.status || "pending";

        if (!schoolId) {
            return res.status(400).json({ ok: false, message: "schoolId is required." });
        }

        const requests = await StudentProfileUpdate.find({ schoolId, status })
            .populate("studentId", "studentName srId currentClassId")
            .populate("requestedBy", "userName role")
            .sort({ createdAt: 1 });

        return res.status(200).json({ ok: true, data: requests });
    } catch (error: any) {
        // console.error("Get All Pending Requests Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error?.message });
    }
};

// ==========================================
// 4. REVIEW REQUEST (Admin Approve/Reject)
// ==========================================
export const reviewProfileUpdateRequest = async (req: RoleBasedRequest, res: Response) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { requestId } = req.params;
        const { action, reviewNote } = req.body;
        const reviewedBy = req.user!._id;

        if (!["approved", "rejected"].includes(action)) {
            return res.status(400).json({ ok: false, message: "Invalid action. Must be 'approved' or 'rejected'." });
        }

        const requestDoc = await StudentProfileUpdate.findById(requestId).session(session);

        if (!requestDoc) throw new Error("Request not found.");
        if (requestDoc.status !== "pending") throw new Error(`Action denied. Request is already ${requestDoc.status}.`);

        if (action === "rejected") {
            requestDoc.status = "rejected";
            requestDoc.reviewNote = reviewNote || "";
            requestDoc.reviewedBy = new Types.ObjectId(reviewedBy); // Cast string securely to ObjectId
            await requestDoc.save({ session });

            await session.commitTransaction();
            session.endSession();
            return res.status(200).json({ ok: true, message: "Update request rejected successfully." });
        }

        // --- APPROVAL LOGIC ---
        const studentDoc: any = await StudentNewModel.findById(requestDoc.studentId).session(session);
        if (!studentDoc) throw new Error("Student document not found.");

        // 🌟 CORRECT MAP SYNTAX: Use .entries() to loop map models securely
        if (requestDoc?.changes) {
            for (const [key, newValue] of requestDoc.changes.entries()) {
                // 🌟 CORRECT MAP SYNTAX: Use .get() to lookup matching map section values
                const sectionType = requestDoc.section?.get(key);

                if (sectionType === "mandatory") {
                    if (!studentDoc.mandatory) studentDoc.mandatory = {};
                    studentDoc.mandatory[key] = newValue;
                } else {
                    if (!studentDoc.nonMandatory) studentDoc.nonMandatory = {};
                    studentDoc.nonMandatory[key] = newValue;
                }
            }
        }

        studentDoc.markModified('mandatory');
        studentDoc.markModified('nonMandatory');

        studentDoc.profileStatus = evaluateProfileStatus(studentDoc);


        await studentDoc.save({ session });

        // Update verification request ledger document
        requestDoc.status = "approved";
        requestDoc.reviewNote = reviewNote || "Verified and approved.";
        requestDoc.reviewedBy = new Types.ObjectId(reviewedBy); // Cast string securely to ObjectId
        await requestDoc.save({ session });

        await session.commitTransaction();
        session.endSession();

        return res.status(200).json({
            ok: true,
            message: "Profile updated and request approved successfully."
        });

    } catch (error: any) {
        await session.abortTransaction();
        session.endSession();
        console.error("Review Request Error:", error);
        return res.status(500).json({ ok: false, message: error.message || "Internal server error", error: error?.message });
    }
};







// ==========================================
// 6. ASSIGN BUS TO STUDENT
// ==========================================
export const assignBusToStudent = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { studentId } = req.params;
        const { busId } = req.body;

        if (!busId) {
            return res.status(400).json({ ok: false, message: "busId is required." });
        }

        // const bus = await Bus.findById(busId);
        // if (!bus) throw new Error("Bus not found.");

        const studentDoc = await StudentNewModel.findByIdAndUpdate(
            studentId,
            { busId: new Types.ObjectId(busId) },
            { new: true }
        );

        if (!studentDoc) throw new Error("Student not found.");

         await createAuditLog(req, {
            action: "edit",
            module: "student",
            targetId: studentDoc._id,
            description: `Bus assigned to thie student (${studentDoc.studentName})`,
            status: "success"
        });



        return res.status(200).json({ ok: true, message: "Bus assigned successfully.", data: studentDoc });
    } catch (error: any) {
        console.error("Assign Bus Error:", error);
        return res.status(500).json({ ok: false, message: error.message || "Internal server error" });
    }
};




// Shared between list + export so filters never drift apart
function buildStudentFilters(query: any) {
    const {
        schoolId, classId, sectionId, search,
        isActive, newOld, gender, bloodGroup,
        admissionNumber, admissionDate, rollNumber, mobileNumber
    } = query;

    const filter: any = { schoolId };

    if (classId) filter.currentClassId = classId;
    if (sectionId) filter.currentSectionId = sectionId;

    if (search) {
        filter.$or = [
            { studentName: { $regex: search, $options: "i" } },
            { srId: { $regex: search, $options: "i" } }
        ];
    }

    if (admissionNumber) filter["nonMandatory.admissionNumber"] = { $regex: admissionNumber, $options: "i" };
    if (admissionDate) filter["nonMandatory.admissionDate"] = admissionDate;
    if (rollNumber) filter["nonMandatory.rollNumber"] = { $regex: rollNumber, $options: "i" };

    if (isActive !== undefined && isActive !== '') filter.isActive = isActive === 'true';
    if (newOld) filter.newOld = { $regex: newOld, $options: "i" };
    if (gender) filter["mandatory.gender"] = gender;
    if (bloodGroup) filter["mandatory.bloodGroup"] = bloodGroup;
    if (mobileNumber) filter["mandatory.mobileNumber"] = { $regex: mobileNumber, $options: "i" };

    return filter;
}

export const exportStudentsV1 = async (req: RoleBasedRequest, res: Response) => {
    try {
        const { schoolId } = req.query;
        if (!schoolId) {
            return res.status(400).json({ ok: false, message: "schoolId is required" });
        }

        const filter = buildStudentFilters(req.query);

        const students = await StudentNewModel.find(filter)
            .select("-__v")
            .populate("currentClassId", "name")
            .populate("currentSectionId", "name")
            .sort({ createdAt: -1 })
            .lean();

        if (!students.length) {
            return res.status(404).json({ ok: false, message: "No students found for the given filters" });
        }

        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet("Students");

        sheet.columns = [
            { header: "_id", key: "_id", width: 26 },
            { header: "schoolId", key: "schoolId", width: 26 },
            { header: "srId", key: "srId", width: 12 },
            { header: "newOld", key: "newOld", width: 10 },
            { header: "studentName", key: "studentName", width: 22 },
            { header: "currentClassId", key: "currentClassId", width: 26 },
            { header: "currentClassName", key: "currentClassName", width: 14 },
            { header: "currentSectionId", key: "currentSectionId", width: 26 },
            { header: "currentSectionName", key: "currentSectionName", width: 14 },
            { header: "isActive", key: "isActive", width: 10 },
            { header: "profileStatus", key: "profileStatus", width: 14 },

            // mandatory.*
            { header: "mandatory.gender", key: "gender", width: 10 },
            { header: "mandatory.dob", key: "dob", width: 14 },
            { header: "mandatory.educationNumber", key: "educationNumber", width: 18 },
            { header: "mandatory.motherName", key: "motherName", width: 20 },
            { header: "mandatory.fatherName", key: "fatherName", width: 20 },
            { header: "mandatory.guardianName", key: "guardianName", width: 20 },
            { header: "mandatory.aadhaarNumber", key: "aadhaarNumber", width: 18 },
            { header: "mandatory.aadhaarName", key: "aadhaarName", width: 20 },
            { header: "mandatory.address", key: "address", width: 30 },
            { header: "mandatory.pincode", key: "pincode", width: 10 },
            { header: "mandatory.mobileNumber", key: "mobileNumber", width: 14 },
            { header: "mandatory.alternateMobile", key: "alternateMobile", width: 14 },
            { header: "mandatory.email", key: "email", width: 22 },
            { header: "mandatory.motherTongue", key: "motherTongue", width: 14 },
            { header: "mandatory.socialCategory", key: "socialCategory", width: 16 },
            { header: "mandatory.minorityGroup", key: "minorityGroup", width: 14 },
            { header: "mandatory.bpl", key: "bpl", width: 8 },
            { header: "mandatory.aay", key: "aay", width: 8 },
            { header: "mandatory.ews", key: "ews", width: 8 },
            { header: "mandatory.cwsn", key: "cwsn", width: 8 },
            { header: "mandatory.impairments", key: "impairments", width: 16 },
            { header: "mandatory.indian", key: "indian", width: 8 },
            { header: "mandatory.outOfSchool", key: "outOfSchool", width: 12 },
            { header: "mandatory.mainstreamedDate", key: "mainstreamedDate", width: 16 },
            { header: "mandatory.disabilityCert", key: "disabilityCert", width: 14 },
            { header: "mandatory.disabilityPercent", key: "disabilityPercent", width: 16 },
            { header: "mandatory.bloodGroup", key: "bloodGroup", width: 10 },

            // nonMandatory.*
            { header: "nonMandatory.facilitiesProvided", key: "facilitiesProvided", width: 18 },
            { header: "nonMandatory.facilitiesForCWSN", key: "facilitiesForCWSN", width: 18 },
            { header: "nonMandatory.screenedForSLD", key: "screenedForSLD", width: 14 },
            { header: "nonMandatory.sldType", key: "sldType", width: 12 },
            { header: "nonMandatory.screenedForASD", key: "screenedForASD", width: 14 },
            { header: "nonMandatory.screenedForADHD", key: "screenedForADHD", width: 14 },
            { header: "nonMandatory.isGiftedOrTalented", key: "isGiftedOrTalented", width: 16 },
            { header: "nonMandatory.participatedInCompetitions", key: "participatedInCompetitions", width: 20 },
            { header: "nonMandatory.participatedInActivities", key: "participatedInActivities", width: 20 },
            { header: "nonMandatory.canHandleDigitalDevices", key: "canHandleDigitalDevices", width: 18 },
            { header: "nonMandatory.heightInCm", key: "heightInCm", width: 12 },
            { header: "nonMandatory.weightInKg", key: "weightInKg", width: 12 },
            { header: "nonMandatory.distanceToSchool", key: "distanceToSchool", width: 14 },
            { header: "nonMandatory.parentEducationLevel", key: "parentEducationLevel", width: 18 },
            { header: "nonMandatory.admissionNumber", key: "admissionNumber", width: 16 },
            { header: "nonMandatory.admissionDate", key: "admissionDate", width: 14 },
            { header: "nonMandatory.rollNumber", key: "rollNumber", width: 12 },
            { header: "nonMandatory.mediumOfInstruction", key: "mediumOfInstruction", width: 16 },
            { header: "nonMandatory.languagesStudied", key: "languagesStudied", width: 16 },
            { header: "nonMandatory.academicStream", key: "academicStream", width: 14 },
            { header: "nonMandatory.subjectsStudied", key: "subjectsStudied", width: 18 },
            { header: "nonMandatory.statusInPreviousYear", key: "statusInPreviousYear", width: 16 },
            { header: "nonMandatory.gradeStudiedLastYear", key: "gradeStudiedLastYear", width: 16 },
            { header: "nonMandatory.enrolledUnder", key: "enrolledUnder", width: 14 },
            { header: "nonMandatory.previousResult", key: "previousResult", width: 14 },
            { header: "nonMandatory.marksObtainedPercentage", key: "marksObtainedPercentage", width: 18 },
            { header: "nonMandatory.daysAttendedLastYear", key: "daysAttendedLastYear", width: 16 },

            { header: "admissionRefId", key: "admissionRefId", width: 26 },
            { header: "createdAt", key: "createdAt", width: 22 },
            { header: "updatedAt", key: "updatedAt", width: 22 },
        ];

        sheet.getRow(1).font = { bold: true };

        for (const s of students as any[]) {
            const m = s.mandatory ?? {};
            const nm = s.nonMandatory ?? {};

            sheet.addRow({
                _id: s._id?.toString() ?? "",
                schoolId: s.schoolId?.toString() ?? "",
                srId: s.srId ?? "",
                newOld: s.newOld ?? "",
                studentName: s.studentName ?? "",
                currentClassId: s.currentClassId?._id?.toString() ?? s.currentClassId?.toString() ?? "",
                currentClassName: s.currentClassId?.name ?? "",
                currentSectionId: s.currentSectionId?._id?.toString() ?? s.currentSectionId?.toString() ?? "",
                currentSectionName: s.currentSectionId?.name ?? "",
                isActive: s.isActive ?? false,
                profileStatus: s.profileStatus ?? "",

                gender: m.gender ?? "",
                dob: m.dob ? new Date(m.dob).toISOString().split("T")[0] : "",
                educationNumber: m.educationNumber ?? "",
                motherName: m.motherName ?? "",
                fatherName: m.fatherName ?? "",
                guardianName: m.guardianName ?? "",
                aadhaarNumber: m.aadhaarNumber ?? "",
                aadhaarName: m.aadhaarName ?? "",
                address: m.address ?? "",
                pincode: m.pincode ?? "",
                mobileNumber: m.mobileNumber ?? "",
                alternateMobile: m.alternateMobile ?? "",
                email: m.email ?? "",
                motherTongue: m.motherTongue ?? "",
                socialCategory: m.socialCategory ?? "",
                minorityGroup: m.minorityGroup ?? "",
                bpl: m.bpl ?? "",
                aay: m.aay ?? "",
                ews: m.ews ?? "",
                cwsn: m.cwsn ?? "",
                impairments: m.impairments ?? "",
                indian: m.indian ?? "",
                outOfSchool: m.outOfSchool ?? "",
                mainstreamedDate: m.mainstreamedDate ?? "",
                disabilityCert: m.disabilityCert ?? "",
                disabilityPercent: m.disabilityPercent ?? "",
                bloodGroup: m.bloodGroup ?? "",

                facilitiesProvided: nm.facilitiesProvided ?? "",
                facilitiesForCWSN: nm.facilitiesForCWSN ?? "",
                screenedForSLD: nm.screenedForSLD ?? "",
                sldType: nm.sldType ?? "",
                screenedForASD: nm.screenedForASD ?? "",
                screenedForADHD: nm.screenedForADHD ?? "",
                isGiftedOrTalented: nm.isGiftedOrTalented ?? "",
                participatedInCompetitions: nm.participatedInCompetitions ?? "",
                participatedInActivities: nm.participatedInActivities ?? "",
                canHandleDigitalDevices: nm.canHandleDigitalDevices ?? "",
                heightInCm: nm.heightInCm ?? "",
                weightInKg: nm.weightInKg ?? "",
                distanceToSchool: nm.distanceToSchool ?? "",
                parentEducationLevel: nm.parentEducationLevel ?? "",
                admissionNumber: nm.admissionNumber ?? "",
                admissionDate: nm.admissionDate ?? "",
                rollNumber: nm.rollNumber ?? "",
                mediumOfInstruction: nm.mediumOfInstruction ?? "",
                languagesStudied: nm.languagesStudied ?? "",
                academicStream: nm.academicStream ?? "",
                subjectsStudied: nm.subjectsStudied ?? "",
                statusInPreviousYear: nm.statusInPreviousYear ?? "",
                gradeStudiedLastYear: nm.gradeStudiedLastYear ?? "",
                enrolledUnder: nm.enrolledUnder ?? "",
                previousResult: nm.previousResult ?? "",
                marksObtainedPercentage: nm.marksObtainedPercentage ?? "",
                daysAttendedLastYear: nm.daysAttendedLastYear ?? "",

                admissionRefId: s.admissionRefId?.toString() ?? "",
                createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : "",
                updatedAt: s.updatedAt ? new Date(s.updatedAt).toISOString() : "",
            });
        }

        const fileName = `students_${schoolId}_${Date.now()}.xlsx`;
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);

        await workbook.xlsx.write(res);
        res.end();

    } catch (error: any) {
        console.error("Export Students Error:", error);
        return res.status(500).json({ ok: false, message: "Internal server error", error: error.message });
    }
};