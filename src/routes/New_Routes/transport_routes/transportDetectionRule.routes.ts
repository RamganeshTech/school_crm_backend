import { Router } from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import {  getAllDetectionRules,
          getDetectionRuleById,
          deleteDetectionRule,  } from "../../../controllers/New_Controllers/transport_controller/classification_controller/transportDetectionRule.controller.js";
          

const transportDetectionRuleRoutes = Router();

transportDetectionRuleRoutes.get(
    "/rules",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getAllDetectionRules
);

transportDetectionRuleRoutes.get(
    "/rules/:ruleId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getDetectionRuleById
);

transportDetectionRuleRoutes.delete(
    "/rules/:ruleId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    deleteDetectionRule
);

export default transportDetectionRuleRoutes;