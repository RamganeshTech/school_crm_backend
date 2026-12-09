import { Router } from "express";
import { multiRoleAuth } from "../../../middleware/multiRoleRequest.js";
import {  answerClassification,
          deleteClassification,
          getAllClassifications,
          getClassificationById,  } from "../../../controllers/New_Controllers/transport_controller/classification_controller/classification.controller.js";
          

const classficationRoutes = Router();


classficationRoutes.get(
    "/",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getAllClassifications
);

classficationRoutes.get(
    "/:classificationId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    getClassificationById
);

classficationRoutes.patch(
    "/:classificationId/answer",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    answerClassification
);

classficationRoutes.delete(
    "/:classificationId",
    multiRoleAuth("correspondent", "administrator", "principal", "viceprincipal"),
    deleteClassification
);

export default classficationRoutes;