// import mongoose from "mongoose";
// import { simulateTrip } from "./tripSimulator.js";

// async function main() {
//     await mongoose.connect(process.env.MONGODB_CONNECTIONSTRING!); // TODO: confirm env var name matches your project

//     await simulateTrip({
//         busId: "6a5df803374b4add593f423e",
//         driverId: "6b13c0b8a5b49e87d29905f4",
//         callerSchoolId: "69ff1f25efd3c8c6f783243d",
//         speedUp: 10,
//     });

//     await mongoose.disconnect();
//     process.exit(0);
// }

// main().catch((err) => {
//     console.error("[simulator] failed:", err);
//     process.exit(1);
// });