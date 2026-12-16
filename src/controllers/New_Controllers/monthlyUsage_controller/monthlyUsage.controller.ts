import { Types } from "mongoose"
import genAI from "../../../config/geminiConfig.js";
import MonthlyUsage from "../../../models/New_Model/monthlyUsage_model/monthlyUsage.model.js";
import StudentRecordModel from "../../../models/New_Model/StudentModel/StudentRecordModel/studentRecord.model.js";
import type { RoleBasedRequest } from "../../../utils/types.js";
import type { Response } from "express";
import { EC2_COST_PER_HOUR_USD, MONGO_MONTHLY_BILL_USD, USD_TO_INR } from "../../../services/cron_services/monthlyUsageCron.js";
import StudentNewModel from "../../../models/New_Model/StudentModel/studentNew.model.js";
import SchoolModel from "../../../models/New_Model/SchoolModel/schoolModel.model.js";

const currentMonth = () => new Date().toISOString().slice(0, 7);

// Since there's no unique index, this is the one place that guarantees
// a single doc per schoolId+month — every helper below goes through it.
const getOrCreateUsageDoc = async (schoolId: string, month: string) => {
  let doc = await MonthlyUsage.findOne({ schoolId, month });
  if (!doc) {
    doc = await MonthlyUsage.create({ schoolId, month });
  }
  return doc;
};

export const trackStorageRequest = async (schoolId: string, type: "upload" | "download") => {
  const month = currentMonth();
  try {
    await MonthlyUsage.updateOne(
      { schoolId, month },
      { $inc: { [`storage.${type}s`]: 1 } },
      { upsert: true }
    );
  } catch (err) {
    console.error("usage track (storage) failed", err);
  }
};

export const trackAiUsage = async (
  schoolId: string,
  promptTokens: number,
  completionTokens: number
) => {
  const month = currentMonth();
  try {
    await MonthlyUsage.updateOne(
      { schoolId, month },
      {
        $inc: {
          "ai.calls": 1,
          "ai.promptTokens": promptTokens,
          "ai.completionTokens": completionTokens,
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.error("usage track (ai) failed", err);
  }
};


// // Run monthly (snapshot script), not per-request
// export const setStorageSnapshot = async (schoolId: string, storageBytes: number) => {
//   const month = currentMonth();
//   await getOrCreateUsageDoc(schoolId, month);
//   return MonthlyUsage.updateOne(
//     { schoolId, month },
//     { $set: { "storage.storageBytes": storageBytes } }
//   );
// };

// Run monthly (admin/billing script), not per-request
export const setComputeCostShare = async (schoolId: string, costShare: number) => {
  const month = currentMonth();
  await getOrCreateUsageDoc(schoolId, month);
  return MonthlyUsage.updateOne(
    { schoolId, month },
    { $set: { "compute.costShare": costShare } },
    { upsert: true }
  );
};

export const setDatabaseCostShare = async (
  schoolId: string,
  costShare: number,
  studentCount: number,
  studentRecordCount: number
) => {
  const month = currentMonth();
  return MonthlyUsage.updateOne(
    { schoolId, month },
    {
      $set: {
        "database.costShare": costShare,
        "database.studentCount": studentCount,
        "database.studentRecordCount": studentRecordCount,
      },
    },
    { upsert: true }
  );
};



const RATES = {
  s3StoragePerGB: 0.023,
  s3UploadPer1000: 0.005,
  s3DownloadPer1000: 0.0004, // GET
  geminiInputPer1M: 0.25,
  geminiOutputPer1M: 1.50,
};

// export const calculateSchoolCost = async (schoolId: string, month: string) => {
//   const usage = await MonthlyUsage.findOne({ schoolId, month });
//   if (!usage) return null;

//   const s3Cost =
//     (usage.storage.storageBytes / 1e9) * RATES.s3StoragePerGB +
//     (usage.storage.requests / 1000) * RATES.s3RequestPer1000;

//   const aiCost =
//     (usage.ai.promptTokens / 1e6) * RATES.geminiInputPer1M +
//     (usage.ai.completionTokens / 1e6) * RATES.geminiOutputPer1M;

//   const totalCost = s3Cost + aiCost + usage.compute.costShare + usage.database.costShare;

//   return { schoolId, month, s3Cost, aiCost, computeCost: usage.compute.costShare, dbCost: usage.database.costShare, totalCost };
// };


export async function callGeminiTracked(
  schoolId: string | Types.ObjectId,
  params: Parameters<typeof genAI.models.generateContent>[0]
) {
  const response = await genAI.models.generateContent(params);

  const promptTokens = response?.usageMetadata?.promptTokenCount ?? 0;
  const completionTokens = response?.usageMetadata?.candidatesTokenCount ?? 0;

  trackAiUsage(schoolId.toString(), promptTokens, completionTokens); // not awaited

  return response;
}


// Run once a month — writes permanent historical record
export const allocateMongoCost = async (
  totalMongoBill: number,
  schools: { schoolId: string; studentCount: number; recordCount: number }[]
) => {
  const totalStudents = schools.reduce((sum, s) => sum + s.studentCount, 0);

  for (const school of schools) {
    const costShare = (totalMongoBill / totalStudents) * school.studentCount;
    await setDatabaseCostShare(school.schoolId, costShare, school.studentCount, school.recordCount);
  }
};

export const getLiveMongoCostShareController = async (req: RoleBasedRequest, res: Response) => {
  try {
    const schoolId = req.query.schoolId as string || req.user?.schoolId;

    if (!schoolId) {
      return res.status(400).json({ ok: false, message: "schoolId is required." });
    }

    const totalMongoBillINR = MONGO_MONTHLY_BILL_USD * USD_TO_INR;

    const counts = await StudentNewModel.aggregate([
      { $group: { _id: "$schoolId", count: { $sum: 1 } } }
    ]);

    const totalStudents = counts.reduce((sum, s) => sum + s.count, 0);
    const thisSchool = counts.find(c => c._id.toString() === schoolId);
    const schoolStudents = thisSchool?.count ?? 0;

    const studentRecordCount = await StudentRecordModel.countDocuments({ schoolId });

    const costShare = totalStudents > 0 ? (totalMongoBillINR / totalStudents) * schoolStudents : 0;

    res.status(200).json({
      ok: true,
      message: "Mongo cost share calculated successfully.",
      data: {
        schoolId,
        totalMongoBillINR,
        schoolStudents,
        totalStudents,
        studentRecordCount,
        costShare,
        isFreeTier: MONGO_MONTHLY_BILL_USD === 0,
      }
    });

  } catch (error: any) {
    console.error("Error calculating live mongo cost share:", error);
    res.status(500).json({ ok: false, message: "Server error. Please try again later.", error: error.message });
  }
};

const getDaysInMonth = (year: number, month: number) => new Date(year, month, 0).getDate(); // month: 1-12

const calculateEc2MonthlyCost = (costPerHour: number, year: number, month: number) => {
  const days = getDaysInMonth(year, month);
  return costPerHour * 24 * days;
};

// export const allocateEc2Cost = async (
//   costPerHour: number,
//   year: number,
//   month: number, // 1-12
//   schools: { schoolId: string; studentCount: number }[]
// ) => {
//   const totalEc2Bill = calculateEc2MonthlyCost(costPerHour, year, month);
//   const totalStudents = schools.reduce((sum, s) => sum + s.studentCount, 0);

//   for (const school of schools) {
//     const costShare = (totalEc2Bill / totalStudents) * school.studentCount;
//     await setComputeCostShare(school.schoolId, costShare);
//   }
// };

export const allocateEc2Cost = async (
  costPerHour: number,
  year: number,
  month: number,
  schools: { schoolId: string }[]
) => {
  const totalEc2Bill = calculateEc2MonthlyCost(costPerHour, year, month);
  const costShare = schools.length > 0 ? totalEc2Bill / schools?.length : 0;

  for (const school of schools) {
    await setComputeCostShare(school.schoolId, costShare);
  }
};

export const getLiveEc2CostShareController = async (req: RoleBasedRequest, res: Response) => {
  try {
    const schoolId = req.query.schoolId as string

    if (!schoolId) {
      return res.status(400).json({ ok: false, message: "schoolId is required." });
    }

    const now = new Date();
    const costPerHourINR = EC2_COST_PER_HOUR_USD * USD_TO_INR;
    const totalEc2Bill = calculateEc2MonthlyCost(costPerHourINR, now.getFullYear(), now.getMonth() + 1);

    const totalSchools = await SchoolModel.countDocuments();
    const costShare = totalSchools > 0 ? totalEc2Bill / totalSchools : 0;

    // still fetch this school's student count — useful for cost-per-student later, just not used to split EC2
    const studentCount = await StudentNewModel.countDocuments({ schoolId });

    res.status(200).json({
      ok: true,
      message: "EC2 cost share calculated successfully.",
      data: { schoolId, costPerHourINR, totalEc2Bill, totalSchools, costShare, studentCount }
    });

  } catch (error: any) {
    console.error("Error calculating live ec2 cost share:", error);
    res.status(500).json({ ok: false, message: "Server error. Please try again later.", error: error.message });
  }
};


export const calculateS3AndAiCost = async (schoolId: string, month: string) => {
  const usage = await MonthlyUsage.findOne({ schoolId, month });
  // if (!usage) return null;

    if (!usage) {
    return {
      schoolId,
      month,
      s3CostINR: 0,
      aiCostINR: 0,
      totalCostINR: 0,
      breakdown: {
        rates: RATES,
        usdToInr: USD_TO_INR,
        s3: {
          storageGB: 0,
          storageCostINR: 0,
          uploads: 0,
          uploadCostINR: 0,
          downloads: 0,
          downloadCostINR: 0,
          totalCostINR: 0,
        },
        ai: {
          calls: 0,
          promptTokens: 0,
          completionTokens: 0,
          inputCostINR: 0,
          outputCostINR: 0,
          totalCostINR: 0,
        },
      },
    };
  }


  const s3StorageCost = (usage.storage.storageBytes / 1e9) * RATES.s3StoragePerGB;
  const s3UploadCost = (usage.storage.uploads / 1000) * RATES.s3UploadPer1000;
  const s3DownloadCost = (usage.storage.downloads / 1000) * RATES.s3DownloadPer1000;
  const s3TotalCostUSD = s3StorageCost + s3UploadCost + s3DownloadCost;

  const aiInputCost = (usage.ai.promptTokens / 1e6) * RATES.geminiInputPer1M;
  const aiOutputCost = (usage.ai.completionTokens / 1e6) * RATES.geminiOutputPer1M;
  const aiTotalCostUSD = aiInputCost + aiOutputCost;

  const totalUSD = s3TotalCostUSD + aiTotalCostUSD;

  //   return {
  //     schoolId,
  //     month,
  //     s3CostINR: s3TotalCostUSD * USD_TO_INR,
  //     aiCostINR: aiTotalCostUSD * USD_TO_INR,
  //     totalCostINR: totalUSD * USD_TO_INR,
  //   };
  // };


  return {
    schoolId,
    month,
    s3CostINR: s3TotalCostUSD * USD_TO_INR,
    aiCostINR: aiTotalCostUSD * USD_TO_INR,
    totalCostINR: totalUSD * USD_TO_INR,
      breakdown: {
      rates: RATES,
      usdToInr: USD_TO_INR,
      s3: {
        storageGB: usage.storage.storageBytes / 1e9,
        storageCostINR: s3StorageCost * USD_TO_INR,
        uploads: usage.storage.uploads,
        uploadCostINR: s3UploadCost * USD_TO_INR,
        downloads: usage.storage.downloads,
        downloadCostINR: s3DownloadCost * USD_TO_INR,
        totalCostINR: s3TotalCostUSD * USD_TO_INR,
      },
      ai: {
        calls: usage.ai.calls,
        promptTokens: usage.ai.promptTokens,
        completionTokens: usage.ai.completionTokens,
        inputCostINR: aiInputCost * USD_TO_INR,
        outputCostINR: aiOutputCost * USD_TO_INR,
        totalCostINR: aiTotalCostUSD * USD_TO_INR,
      },
    },
  };
};


export const getS3AndAiCostController = async (req: RoleBasedRequest, res: Response) => {
  try {
    const schoolId = req.query.schoolId as string || req.user?.schoolId;
    const month = req.query.month as string;

    if (!schoolId || !month) {
      return res.status(400).json({ ok: false, message: "schoolId and month are required." });
    }

    const result = await calculateS3AndAiCost(schoolId, month);

    if (!result) {
      return res.status(404).json({ ok: false, message: "No usage data found for this school/month." });
    }

    res.status(200).json({
      ok: true,
      message: "S3 and AI cost calculated successfully.",
      data: result
    });

  } catch (error: any) {
    console.error("Error calculating S3/AI cost:", error);
    res.status(500).json({ ok: false, message: "Server error. Please try again later.", error: error.message });
  }
};

export const getUsageBySchool = async (req: RoleBasedRequest, res: Response) => {
  try {
    const schoolId = req.query.schoolId as string
    const month = req.query.month as string

    if (!schoolId) {
      return res.status(400).json({ ok: false, message: "schoolId is required." });
    }


    if (!month) {
      return res.status(400).json({ ok: false, message: "month is required." });
    }

    const usage = await MonthlyUsage.findOne({ schoolId, month })

    res.status(200).json({
      ok: true,
      message: "Usage history fetched successfully.",
      data: usage
    });

  } catch (error: any) {
    console.error("Error fetching usage by school:", error);
    res.status(500).json({ ok: false, message: "Server error. Please try again later.", error: error.message });
  }
};