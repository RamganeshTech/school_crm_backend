import { Router } from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { generateFleetReport, getAllFleetReports, getFleetReportById, getLatestFleetReport } from "../../../controllers/New_Controllers/transport_controller/aiReport_controller/aiFleetReport.controller.js";

const aiFleetReportRoutes = Router();

aiFleetReportRoutes.post(
    "/generate",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    generateFleetReport
);


aiFleetReportRoutes.get(
    "/latest",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getLatestFleetReport
);

aiFleetReportRoutes.get(
    "/",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getAllFleetReports
);



aiFleetReportRoutes.get(
    "/:reportId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getFleetReportById
);


export default aiFleetReportRoutes;