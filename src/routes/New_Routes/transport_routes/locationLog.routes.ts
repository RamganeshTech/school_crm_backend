import express from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { createDailyTripLog, deleteDailyTripLog, getAllDailyTripLogs, getDailyTripAnalytics, getDailyTripLogById, updateDailyTripLog } from "../../../controllers/New_Controllers/transport_controller/dailyTripLog.controllers.js";
import { autoEndTrip, autoEndTripV1, autoStartTrip, autoStartTripV1, endTrip, getLiveBusLocation, getTripLocationHistory, startTrip, updateOdometer } from "../../../controllers/New_Controllers/transport_controller/locationlog.controller.js";

// upload.any() so every file (statutoryDocuments_0, statutoryDocuments_1, ...) lands in req.files as a flat array

const locationLogRoutes = express.Router();



locationLogRoutes.post("/trips/start",  // "start trip" button is clicked , this api is called 
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "driver"),

    // multiRoleAuth("driver"),
    startTrip);

locationLogRoutes.post("/trips/:tripId/end",
    // multiRoleAuth("driver"),
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "driver"),

    endTrip);


locationLogRoutes.post("/trips/auto-start",   // fired by Flutter geofence EXIT callback
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "driver"),
    autoStartTrip);

locationLogRoutes.post("/trips/auto-end",     // fired by Flutter geofence ENTER callback
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "driver"),
    autoEndTrip);


locationLogRoutes.post("/v1/trips/auto-start",   // fired by Flutter geofence EXIT callback
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "driver"),
    autoStartTripV1);

locationLogRoutes.post("/v1/trips/auto-end",     // fired by Flutter geofence ENTER callback
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "driver"),
    autoEndTripV1);


locationLogRoutes.patch("/trips/:tripId/odometer",
    // multiRoleAuth("driver"),
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "driver"),

    updateOdometer);


locationLogRoutes.get("/trips/live/:busId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "parent", "driver"),
    getLiveBusLocation);



locationLogRoutes.get("/trips/location-history/:schoolId/:tripId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal", "accountant", "parent"),
    getTripLocationHistory);


export default locationLogRoutes;