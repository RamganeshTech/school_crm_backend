// utils/transportAnomalyDetection.util.ts
import { Types } from 'mongoose';
import { DetectionRuleModel } from '../../../../models/New_Model/transport_model/classification_model/transportDetectionRule.model.js';
import type { RoleBasedRequest } from '../../../../utils/types.js';
import type { Response } from 'express';
import { createAuditLog } from '../../audit_controllers/audit.controllers.js';



export const getAllDetectionRules = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const schoolId = new Types.ObjectId(req.user.schoolId);
        const { active, category, busId } = req.query;

        const filter: Record<string, any> = { schoolId };
        if (active !== undefined) filter.active = active === "true";
        if (category) filter["match.category"] = category;
        if (busId) filter["match.busId"] = new Types.ObjectId(busId as string);

        const rules = await DetectionRuleModel.find(filter)
            .populate("createdBy", "userName")
            .populate("createdFromQuestionId", "title _id")
            .sort({ createdAt: -1 });

        return res.status(200).json({ ok: true, data: rules });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error fetching detection rules", error: err?.message });
    }
};

export const getDetectionRuleById = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const { ruleId } = req.params;
        const schoolId = new Types.ObjectId(req.user.schoolId);

        const rule = await DetectionRuleModel.findOne({ _id: ruleId, schoolId })
            .populate("createdBy", "userName")
            .populate("createdFromQuestionId", "title _id")

        if (!rule) {
            return res.status(404).json({ ok: false, message: "Detection rule not found" });
        }

        return res.status(200).json({ ok: true, data: rule });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error fetching detection rule", error: err?.message });
    }
};

export const deleteDetectionRule = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: "Unauthorized" });
        }

        const { ruleId } = req.params;
        const schoolId = new Types.ObjectId(req.user.schoolId);

        const rule = await DetectionRuleModel.findOneAndDelete({ _id: ruleId, schoolId });

        if (!rule) {
            return res.status(404).json({ ok: false, message: "Detection rule not found" });
        }

        await createAuditLog(req, {
            action: "delete",
            module: "transportDetectionRule",
            targetId: rule._id,
            description: `Rule deleted: "${rule.description}" (had ${rule.hits} hit${rule.hits === 1 ? "" : "s"})`,
            status: "success",
        });

        return res.status(200).json({ ok: true, message: "Detection rule deleted", data: rule });
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Error deleting detection rule", error: err?.message });
    }
};