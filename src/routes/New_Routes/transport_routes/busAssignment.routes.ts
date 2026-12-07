import express from "express";
import { upload } from "../../../utils/s4UploadsNew.js";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { createSubstitute, getAllSubstitutes, getAssignmentKpis, getSubstituteById, getTodaysAssignments, updateSubstitute } from "../../../controllers/New_Controllers/transport_controller/busAssignment.controller.js";


const busAssignmentRoutes = express.Router();


busAssignmentRoutes.post("/assignments/substitute", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), createSubstitute);
busAssignmentRoutes.get("/assignments/substitute", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), getAllSubstitutes);
busAssignmentRoutes.get("/assignments/substitute/:id", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), getSubstituteById);
busAssignmentRoutes.put("/assignments/substitute/:id", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), updateSubstitute);
busAssignmentRoutes.get("/assignments/today", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), getTodaysAssignments);
busAssignmentRoutes.get("/assignments/kpis", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), getAssignmentKpis);

export default busAssignmentRoutes;