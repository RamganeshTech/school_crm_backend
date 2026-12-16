import cron from "node-cron";
import { allocateEc2Cost, allocateMongoCost } from "../../controllers/New_Controllers/monthlyUsage_controller/monthlyUsage.controller.js";
import StudentNewModel from "../../models/New_Model/StudentModel/studentNew.model.js";
import StudentRecordModel from "../../models/New_Model/StudentModel/StudentRecordModel/studentRecord.model.js";

export const MONGO_MONTHLY_BILL_USD = 0;      // update from Atlas billing each month (0 since you're under 512MB free tier)
export const EC2_COST_PER_HOUR_USD = 0.0259;   // t3.small on-demand rate (in dollar)
export const USD_TO_INR = 91.98;              // update this monthly/as needed

const isLastDayOfMonth = (date: Date) => {
    const tomorrow = new Date(date);
    tomorrow.setDate(date.getDate() + 1);
    return tomorrow.getDate() === 1;
};

export const scheduleMonthlyUsageCron = () => {

    cron.schedule("0 22 * * *", async () => {
        const now = new Date();
        if (!isLastDayOfMonth(now)) return;

        console.log("Running monthly usage cron...");

        try {
            const studentCounts = await StudentNewModel.aggregate([
                { $group: { _id: "$schoolId", count: { $sum: 1 } } }
            ]);

            const recordCounts = await StudentRecordModel.aggregate([
                { $group: { _id: "$schoolId", count: { $sum: 1 } } }
            ]);

            const schools = studentCounts.map(c => ({
                schoolId: c._id.toString(),
                studentCount: c.count,
                recordCount: recordCounts.find(r => r._id.toString() === c._id.toString())?.count ?? 0,
            }));

            const mongoMonthlyBillINR = MONGO_MONTHLY_BILL_USD * USD_TO_INR;
            const ec2CostPerHourINR = EC2_COST_PER_HOUR_USD * USD_TO_INR;

            await allocateMongoCost(mongoMonthlyBillINR, schools);
            await allocateEc2Cost(ec2CostPerHourINR, now.getFullYear(), now.getMonth() + 1, schools);

            console.log("Monthly usage cron completed.");
        } catch (err) {
            console.error("Monthly usage cron failed:", err);
        }
    });
};