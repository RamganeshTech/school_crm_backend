import { type Response, type NextFunction } from "express";
import { Types } from "mongoose";
import { DEFAULT_MISUSE_WEIGHTS, DEFAULT_THRESHOLDS, TransportDetectionConfigModel, type IMisuseWeights, type IThresholds } from "../../../models/New_Model/transport_model/transportDetectionThreshold.model.js";
import type { RoleBasedRequest } from "../../../utils/types.js";

// NOTE: adjust these two lines to however schoolId / userId are actually
// attached to the authenticated request in this project (req.user, req.school,
// a decoded JWT payload, etc.) — placeholders until I see your auth middleware.
const getSchoolId = (req: RoleBasedRequest): string | undefined => (req as any).user?.schoolId;
const getUserId = (req: RoleBasedRequest): string | undefined => (req as any).user?._id;

// Builds a { "thresholds.key": { from, to } } diff for only the keys that
// actually changed, so history entries don't record no-op "updates".
function diffObject<T extends object>(
    prefix: string,
    before: T,
    incoming: Partial<T>
): Record<string, { from: unknown; to: unknown }> {
    const diff: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of Object.keys(incoming) as (keyof T)[]) {
        const from = before[key];
        const to = incoming[key];
        if (to !== undefined && to !== from) {
            diff[`${prefix}.${String(key)}`] = { from, to };
        }
    }
    return diff;
}

export const getDetectionConfig = async (req: RoleBasedRequest, res: Response, next: NextFunction) => {
    try {
        const schoolId = getSchoolId(req);
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ success: false, message: "Valid schoolId is required." });
        }

        const config = await TransportDetectionConfigModel.getOrCreateForSchool(schoolId);
        return res.status(200).json({ success: true, data: config });
    } catch (err) {
        next(err);
    }
};


export const updateDetectionConfig = async (req: RoleBasedRequest, res: Response, next: NextFunction) => {
    try {
        const schoolId = getSchoolId(req);
        const userId = getUserId(req);
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ success: false, message: "Valid schoolId is required." });
        }

        const incomingThresholds: Partial<IThresholds> | undefined = req.body?.thresholds;
        const incomingWeights: Partial<IMisuseWeights> | undefined = req.body?.misuseWeights;

        if (!incomingThresholds && !incomingWeights) {
            return res.status(400).json({
                success: false,
                message: "Provide at least one of: thresholds, misuseWeights.",
            });
        }

        if (incomingWeights) {
            const merged = { ...DEFAULT_MISUSE_WEIGHTS, ...incomingWeights };
            const sum = Object.values(merged).reduce((a, b) => a + b, 0);
            if (sum !== 100) {
                return res.status(400).json({
                    success: false,
                    message: `misuseWeights must sum to 100 (got ${sum}).`,
                });
            }
        }

        const config = await TransportDetectionConfigModel.getOrCreateForSchool(schoolId);

        let diff: Record<string, { from: unknown; to: unknown }> = {};

        if (incomingThresholds) {
            diff = { ...diff, ...diffObject("thresholds", config.thresholds, incomingThresholds) };
            config.thresholds = { ...config.thresholds, ...incomingThresholds };
        }

        if (incomingWeights) {
            diff = { ...diff, ...diffObject("misuseWeights", config.misuseWeights, incomingWeights) };
            config.misuseWeights = { ...config.misuseWeights, ...incomingWeights };
        }

        if (Object.keys(diff).length === 0) {
            // Nothing actually changed — return as-is without bumping version.
            return res.status(200).json({ success: true, data: config });
        }

        config.updatedBy = userId && Types.ObjectId.isValid(userId) ? new Types.ObjectId(userId) : null;
        config._pendingDiff = diff;

        await config.save();

        return res.status(200).json({ success: true, data: config });
    } catch (err) {
        next(err);
    }
};

export const resetDetectionConfigToDefaults = async (req: RoleBasedRequest, res: Response, next: NextFunction) => {
    try {
        const schoolId = getSchoolId(req);
        const userId = getUserId(req);
        if (!schoolId || !Types.ObjectId.isValid(schoolId)) {
            return res.status(400).json({ success: false, message: "Valid schoolId is required." });
        }

        const config = await TransportDetectionConfigModel.getOrCreateForSchool(schoolId);

        const diff: Record<string, { from: unknown; to: unknown }> = {
            "thresholds.*": { from: "custom", to: "defaults" },
            "misuseWeights.*": { from: "custom", to: "defaults" },
        };

        config.thresholds = { ...DEFAULT_THRESHOLDS };
        config.misuseWeights = { ...DEFAULT_MISUSE_WEIGHTS };
        config.updatedBy = userId && Types.ObjectId.isValid(userId) ? new Types.ObjectId(userId) : null;
        config._pendingDiff = diff;

        await config.save();

        return res.status(200).json({ success: true, data: config });
    } catch (err) {
        next(err);
    }
};