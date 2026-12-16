import { 
    getUsageBySchool,
    getLiveMongoCostShareController,
    getLiveEc2CostShareController
 } from "../../../controllers/New_Controllers/monthlyUsage_controller/monthlyUsage.controller.js";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import express from 'express';

const monthlyUsageRoutes = express.Router();

// ==========================================
// 1. GET USAGE FOR A SCHOOL + MONTH
// ==========================================
monthlyUsageRoutes.get('/get',
    multiRoleAuth("correspondent", "administrator"),
    getUsageBySchool
);

// ==========================================
// 2. LIVE MONGODB COST SHARE
// ==========================================
monthlyUsageRoutes.get('/mongo-cost',
    multiRoleAuth("correspondent", "administrator"),
    getLiveMongoCostShareController
);

// ==========================================
// 3. LIVE EC2 COST SHARE
// ==========================================
monthlyUsageRoutes.get('/ec2-cost',
    multiRoleAuth("correspondent", "administrator"),
    getLiveEc2CostShareController
);

export default monthlyUsageRoutes