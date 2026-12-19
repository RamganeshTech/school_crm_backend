import express from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { createDailyTripLog, deleteDailyTripLog, getAllDailyTripLogs, getBusKmComparisonChart, getBusTravelledRoutes, getBusTripAnalyticsByBusId, getDailyTripAnalytics, getDailyTripLogById, updateDailyTripLog } from "../../../controllers/New_Controllers/transport_controller/dailyTripLog.controllers.js";

// upload.any() so every file (statutoryDocuments_0, statutoryDocuments_1, ...) lands in req.files as a flat array

const dailyTripLogRoutes = express.Router();

dailyTripLogRoutes.post(
    "/create",
    multiRoleAuth("administrator", "correspondent"),
    createDailyTripLog
);

dailyTripLogRoutes.get("/",
    //  multiRoleAuth("administrator", "correspondent"),
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant"),


    getAllDailyTripLogs);


dailyTripLogRoutes.get("/:id",
    //  multiRoleAuth("administrator", "correspondent"),
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant"),


    getDailyTripLogById);

dailyTripLogRoutes.put(
    "/:id",
    multiRoleAuth("administrator", "correspondent"),
    updateDailyTripLog
);

dailyTripLogRoutes.delete("/:id", multiRoleAuth("administrator", "correspondent"), deleteDailyTripLog);

dailyTripLogRoutes.get("/analytics/:schoolId",
    //  multiRoleAuth("administrator", "correspondent"), 
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant"),

    getDailyTripAnalytics);


// not used int he website
dailyTripLogRoutes.get("/analytics/bus/:busId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getBusTripAnalyticsByBusId
);


dailyTripLogRoutes.get("/analytics/bus/km-comparison/:busId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getBusKmComparisonChart
);

dailyTripLogRoutes.get("/analytics/bus/travelled-routes/:busId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getBusTravelledRoutes
);

export default dailyTripLogRoutes;