import express from "express";
import {
    getMyAttendanceForDate,
    getMyMonthlyAttendance,
    markMyAttendance,
    getAllStaffMonthlyAttendance
} from "../../../controllers/New_Controllers/staffAttendance_controller/staffAttendance.controller.js";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { featureGuard } from "../../../middleware/featureGuard.js";

const staffAttendanceRoutes = express.Router();

// ==============================================================================
// 1. SELF ATTENDANCE (any logged-in staff)
// ==============================================================================

// GET: My attendance for a particular date
staffAttendanceRoutes.get(
    "/me/date",
    multiRoleAuth("correspondent" , "teacher" , "principal" , "viceprincipal" , "administrator" , "parent" , "accountant" , "driver"),
    // featureGuard("staffAttendance"),
    getMyAttendanceForDate
);

// GET: My attendance for a given month (calendar view)
staffAttendanceRoutes.get(
    "/me/month",
    // multiRoleAuth("administrator", "correspondent", "principal", "teacher"),
    multiRoleAuth("correspondent" , "teacher" , "principal" , "viceprincipal" , "administrator" , "parent" , "accountant" , "driver"),

    // featureGuard("staffAttendance"),
    getMyMonthlyAttendance
);

// POST: Mark/update MY OWN attendance for today only
staffAttendanceRoutes.post(
    "/me/mark",
    // multiRoleAuth("administrator", "correspondent", "principal", "teacher"),
    multiRoleAuth("correspondent" , "teacher" , "principal" , "viceprincipal" , "administrator" , "parent" , "accountant" , "driver"),

    // featureGuard("staffAttendance"),
    markMyAttendance
);

// ==============================================================================
// 2. OVERVIEW (Higher officials only)
// ==============================================================================

// GET: All staff attendance for a given month
staffAttendanceRoutes.get(
    "/overview/month",
    multiRoleAuth("administrator", "correspondent", "principal", "viceprincipal"),
    // featureGuard("staffAttendance"),
    getAllStaffMonthlyAttendance
);

export default staffAttendanceRoutes;