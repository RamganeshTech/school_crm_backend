import express from 'express'
import { assignRolesToUser, createUser, deleteUser, isAuthenticated, loginUser, logoutUser, updateUser, getParentStudents, createUserV1, requestPasswordReset, resetPassword, updateProfileImg, registerFcmToken, updateDriverBusId, updateOwnBusId, updateOwnBusIdV1, getUserDropDownByRole } from '../../../controllers/New_Controllers/user_contorllers/user.controllers.js';
import { multiRoleAuth } from '../../../middleware/multiRoleRequest.js';
import { getSingleUser, getUsersBySchool } from '../../../controllers/New_Controllers/user_contorllers/userUtil.controller.js';
import { upload } from "../../../utils/s4UploadsNew.js";


const userRoutes = express.Router()

// but this is old , belwo normal '/create' is the new one 
userRoutes.post('/create', multiRoleAuth("correspondent", "administrator"), createUser);
userRoutes.post('/v1/create', multiRoleAuth("correspondent", "administrator"), createUserV1);

userRoutes.post('/login', loginUser);
userRoutes.post('/logout', logoutUser);
userRoutes.get('/isauthenticated',
    multiRoleAuth("correspondent", "teacher", "principal", "parent", "accountant", "administrator", "viceprincipal", "driver"),
    isAuthenticated);

userRoutes.delete("/delete/:id",
    multiRoleAuth("correspondent", "administrator"),
    deleteUser);

userRoutes.put("/update/:id",
    multiRoleAuth("correspondent", "teacher", "principal", "parent", "accountant", "administrator", "viceprincipal", "driver"),
    updateUser);


userRoutes.put("/update-profile-img/:id",
    upload.single("file"), // Image
    multiRoleAuth("correspondent", "teacher", "principal", "parent", "accountant", "administrator", "viceprincipal", "driver"),
    updateProfileImg);




userRoutes.put("/driver/update-bus/:id",
    multiRoleAuth("correspondent", "administrator", "principal"),
    updateDriverBusId);


userRoutes.put("/driver-only/update-bus",
    multiRoleAuth("driver"),
    updateOwnBusId);


userRoutes.put("/v1/driver-only/update-bus",
    multiRoleAuth("driver"),
    updateOwnBusIdV1);


    
userRoutes.get("/drop-down/users/:schoolId/:role",
    multiRoleAuth("correspondent", "principal","administrator", "viceprincipal"),
    getUserDropDownByRole);





//  new route (in role  if you send the all in the role params , then youll get all the users irrespective of role)
userRoutes.get(
    "/:role/:schoolId",
    multiRoleAuth("correspondent", "teacher", "principal", "parent", "accountant", "administrator", "viceprincipal"),
    getUsersBySchool
);

userRoutes.get(
    "/:userId",
    multiRoleAuth("correspondent", "teacher", "principal", "administrator", "viceprincipal", "parent", "accountant", "driver"),
    getSingleUser
);


userRoutes.put(
    "/assignrole/:userId",
    multiRoleAuth("correspondent", "administrator", "principal"),
    assignRolesToUser
);



userRoutes.get(
    "/associated-students/get/:userId",
    multiRoleAuth("correspondent", "administrator", "parent"),
    getParentStudents
);


userRoutes.post("/forgot-password", requestPasswordReset);
userRoutes.post("/reset-password/:id/:token", resetPassword);

userRoutes.post("/register-fcm-token",
    multiRoleAuth("correspondent", "teacher", "principal", "administrator", "viceprincipal", "parent", "accountant"),
    registerFcmToken);



export default userRoutes;