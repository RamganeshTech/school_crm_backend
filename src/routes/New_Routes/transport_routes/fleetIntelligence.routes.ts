import { Router } from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import { getBusTravelRanking, getFleetKpis, getFleetWatchlist, getFleetWatchlistV1, getFuelEfficiency, getKmComparisonSummary, getKmDiscrepancyReport } from "../../../controllers/New_Controllers/transport_controller/fleetInterlligence.controller.js";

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



fleetIntelligenceRoutes.get(
    "/v1/watchlist",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getFleetWatchlistV1
);


fleetIntelligenceRoutes.get(
    "/fuel-efficiency",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getFuelEfficiency
);


fleetIntelligenceRoutes.get("/bus-travel-ranking",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getBusTravelRanking
);


export default fleetIntelligenceRoutes;