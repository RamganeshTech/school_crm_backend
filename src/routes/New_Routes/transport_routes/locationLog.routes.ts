import express from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { createDailyTripLog, deleteDailyTripLog, getAllDailyTripLogs, getDailyTripAnalytics, getDailyTripLogById, updateDailyTripLog } from "../../../controllers/New_Controllers/transport_controller/dailyTripLog.controllers.js";
import { endTrip, getLiveBusLocation, getTripLocationHistory, startTrip, updateOdometer } from "../../../controllers/New_Controllers/transport_controller/locationlog.controller.js";

// upload.any() so every file (statutoryDocuments_0, statutoryDocuments_1, ...) lands in req.files as a flat array

const locationLogRoutes = express.Router();



locationLogRoutes.post("/trips/:tripId/start",  // "start trip" button is clicked , this api is called 
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant"),

    // multiRoleAuth("driver"),
    startTrip);

locationLogRoutes.post("/trips/:tripId/end",
    // multiRoleAuth("driver"),
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant"),

    endTrip);

locationLogRoutes.patch("/trips/:tripId/odometer",
    // multiRoleAuth("driver"),
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant"),

    updateOdometer);


locationLogRoutes.get("/trips/live/:busId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "parent"),
    getLiveBusLocation);



locationLogRoutes.get("/trips/location-history/:schoolId/:tripId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "parent"),
    getTripLocationHistory);


export default locationLogRoutes;