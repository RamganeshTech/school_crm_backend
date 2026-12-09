import { Router } from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { getDetectionConfig, resetDetectionConfigToDefaults, updateDetectionConfig } from "../../../controllers/New_Controllers/transport_controller/transportDetectionThreshold.controller.js";


const transportDetectionRoutes = Router();

transportDetectionRoutes.get("/", multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"), getDetectionConfig);

transportDetectionRoutes.put(
    "/",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    updateDetectionConfig
);

transportDetectionRoutes.post(
    "/reset",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    resetDetectionConfigToDefaults
);

export default transportDetectionRoutes;