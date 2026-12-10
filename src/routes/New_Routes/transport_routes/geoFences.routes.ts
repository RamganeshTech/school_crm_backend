import express from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import {
    createGeofence,
    getAllGeofences,
    getGeofenceById,
    updateGeofence,
    deleteGeofence,
    findContainingGeofences,
    getAllGeofencesDropDown,
} from "../../../controllers/New_Controllers/transport_controller/geoFence_controller/geoFences.controller.js";

const geofenceRoutes = express.Router();

geofenceRoutes.post("", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), createGeofence);
geofenceRoutes.get("/:schoolId", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), getAllGeofences);
geofenceRoutes.get("/:id", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), getGeofenceById);
geofenceRoutes.get("/:schoolId/drop-down", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), getAllGeofencesDropDown);
geofenceRoutes.put("/:schoolId/:id", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), updateGeofence);
geofenceRoutes.delete("/:id", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), deleteGeofence);
geofenceRoutes.get("/check/contains", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), findContainingGeofences);

export default geofenceRoutes;