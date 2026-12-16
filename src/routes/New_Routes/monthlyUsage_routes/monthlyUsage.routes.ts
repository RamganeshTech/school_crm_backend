import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import express  from 'express';


const monthlyUsageRoutes = express.Router();

// ==========================================
// 1. CREATE MARK REPORT
// ==========================================
// monthlyUsageRoutes.get('/get',
//     multiRoleAuth("correspondent", "administrator",),
//     // featureGuard("marks"), // Adjust this feature name to match your database settings
//     createMarkReport
// );


export default monthlyUsageRoutes