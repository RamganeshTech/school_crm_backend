import MonthlyUsage from "../../../models/New_Model/monthlyUsage_model/monthlyUsage.model.js";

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

export const trackStorageRequest = async (schoolId: string) => {
  const month = currentMonth();
  try {
    await MonthlyUsage.updateOne(
      { schoolId, month },
      { $inc: { "storage.requests": 1 } },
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
  try {
    const month = currentMonth();
    await getOrCreateUsageDoc(schoolId, month);
    await MonthlyUsage.updateOne(
      { schoolId, month },
      {
        $inc: {
          "ai.calls": 1,
          "ai.promptTokens": promptTokens,
          "ai.completionTokens": completionTokens,
        },
      }
    );
  } catch (err) {
    console.error("usage track (ai) failed", err);
  }
};

// Run monthly (snapshot script), not per-request
export const setStorageSnapshot = async (schoolId: string, storageBytes: number) => {
  const month = currentMonth();
  await getOrCreateUsageDoc(schoolId, month);
  return MonthlyUsage.updateOne(
    { schoolId, month },
    { $set: { "storage.storageBytes": storageBytes } }
  );
};

// Run monthly (admin/billing script), not per-request
export const setComputeCostShare = async (schoolId: string, costShare: number) => {
  const month = currentMonth();
  await getOrCreateUsageDoc(schoolId, month);
  return MonthlyUsage.updateOne(
    { schoolId, month },
    { $set: { "compute.costShare": costShare } }
  );
};

export const setDatabaseCostShare = async (schoolId: string, costShare: number) => {
  const month = currentMonth();
  await getOrCreateUsageDoc(schoolId, month);
  return MonthlyUsage.updateOne(
    { schoolId, month },
    { $set: { "database.costShare": costShare } }
  );
};



const RATES = {
  s3StoragePerGB: 0.023,
  s3RequestPer1000: 0.005,
  geminiInputPer1M: 0.75,
  geminiOutputPer1M: 3.75,
};

export const calculateSchoolCost = async (schoolId: string, month: string) => {
  const usage = await MonthlyUsage.findOne({ schoolId, month });
  if (!usage) return null;

  const s3Cost =
    (usage.storage.storageBytes / 1e9) * RATES.s3StoragePerGB +
    (usage.storage.requests / 1000) * RATES.s3RequestPer1000;

  const aiCost =
    (usage.ai.promptTokens / 1e6) * RATES.geminiInputPer1M +
    (usage.ai.completionTokens / 1e6) * RATES.geminiOutputPer1M;

  const totalCost = s3Cost + aiCost + usage.compute.costShare + usage.database.costShare;

  return { schoolId, month, s3Cost, aiCost, computeCost: usage.compute.costShare, dbCost: usage.database.costShare, totalCost };
};