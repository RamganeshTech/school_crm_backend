// controllers/transport_controllers/fleetReport.controller.ts
import { type Response } from 'express';
import { Types } from 'mongoose';
import type { RoleBasedRequest } from '../../../../utils/types.js';
import { resolveDateRange, type DateRangeType } from '../trasnportUtils.js';
import { buildReportData } from './reportData.util.js';
import { FleetReportModel } from '../../../../models/New_Model/transport_model/aiReport_model/aiFleetReport.model.js';
import { draftReportNarrative } from './reportNarrative.util.js';

export const generateFleetReport = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: 'Unauthorized' });
        }

        const schoolId = req.user.schoolId as string;
        const rangeType = (req.query.rangeType as DateRangeType) || 'week';
        const customStart = req.query.startDate as string | undefined;
        const customEnd = req.query.endDate as string | undefined;

        let startDate: Date, endDate: Date;
        try {
            ({ startDate, endDate } = resolveDateRange(rangeType, customStart, customEnd));
        } catch (err: any) {
            return res.status(400).json({ ok: false, message: err.message });
        }

        const data = await buildReportData(schoolId, startDate, endDate);
        const { sections, aiGenerated } = await draftReportNarrative(data, schoolId);

        const report = await FleetReportModel.create({
            schoolId: new Types.ObjectId(schoolId),
            rangeType,
            startDate,
            endDate,
            generatedBy: 'manual',
            requestedBy: new Types.ObjectId(req.user._id),
            sources: data.sources,
            headline: data.headline,
            watchlistTop: data.watchlistTop,
            fuelTable: data.fuelTable,
            learnedRules: data.learnedRules,
            narrative: sections,
            aiGenerated,
        });

        return res.status(201).json({ ok: true, data: report });
    } catch (error: any) {
        console.error(error);
        return res.status(500).json({ ok: false, message: error?.message || 'Failed to generate fleet report' });
    }
};

export const getAllFleetReports = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: 'Unauthorized' });
        }

        const schoolId = new Types.ObjectId(req.user.schoolId);
        const { rangeType } = req.query;

        const filter: Record<string, any> = { schoolId };
        if (rangeType) filter.rangeType = rangeType;

        const reports = await FleetReportModel.find(filter).sort({ generatedAt: -1 }).limit(50);

        return res.status(200).json({ ok: true, data: reports });
    } catch (error: any) {
        console.error(error);
        return res.status(500).json({ ok: false, message: error?.message || 'Failed to fetch fleet reports' });
    }
};

export const getFleetReportById = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: 'Unauthorized' });
        }

        const { reportId } = req.params;
        const schoolId = new Types.ObjectId(req.user.schoolId);

        const report = await FleetReportModel.findOne({ _id: reportId, schoolId });
        if (!report) {
            return res.status(404).json({ ok: false, message: 'Fleet report not found' });
        }

        return res.status(200).json({ ok: true, data: report });
    } catch (error: any) {
        console.error(error);
        return res.status(500).json({ ok: false, message: error?.message || 'Failed to fetch fleet report' });
    }
};


export const getLatestFleetReport = async (req: RoleBasedRequest, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ ok: false, message: 'Unauthorized' });
        }

        const schoolId = new Types.ObjectId(req.user.schoolId);
        const { rangeType } = req.query;

        const filter: Record<string, any> = { schoolId };
        if (rangeType) filter.rangeType = rangeType;

        const report = await FleetReportModel.findOne(filter).sort({ generatedAt: -1 });

        if (!report) {
            return res.status(404).json({ ok: false, message: 'No fleet reports found' });
        }

        return res.status(200).json({ ok: true, data: report });
    } catch (error: any) {
        console.error(error);
        return res.status(500).json({ ok: false, message: error?.message || 'Failed to fetch latest fleet report' });
    }
};