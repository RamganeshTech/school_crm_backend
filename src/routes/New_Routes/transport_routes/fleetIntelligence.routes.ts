import { Router } from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { getFleetKpis, getFleetWatchlist, getKmComparisonSummary, getKmDiscrepancyReport } from "../../../controllers/New_Controllers/transport_controller/fleetInterlligence.controller.js";

const fleetIntelligenceRoutes = Router();

fleetIntelligenceRoutes.get(
    "/kpis",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getFleetKpis
);

fleetIntelligenceRoutes.get(
    "/km-discrepancy",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getKmDiscrepancyReport
);


fleetIntelligenceRoutes.get(
    "/km-comparison-summary",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getKmComparisonSummary
);

fleetIntelligenceRoutes.get(
    "/watchlist",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getFleetWatchlist
);

export default fleetIntelligenceRoutes;