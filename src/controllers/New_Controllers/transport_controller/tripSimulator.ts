// // import { coreTripStart } from "./yourTripStartFile";       // TODO: plug in your real start-trip function
// // import { endTrip } from "./yourEndTripFile";                // TODO: plug in your real end-trip function

// import { closeTripCore, handleLocationPing } from "./locationlog.controller.js";

// // Exact pings from trip 6b1e1dd7e9c2556e4a463957 (DL-2026-0080), relative offsets from trip start
// const RECORDED_PINGS = [
//     { lat: 9.9243701, lng: 78.1478951, speed: 0, accuracy: 13.517, offsetSec: 2 },
//     { lat: 9.9243524, lng: 78.1479128, speed: 4.165, accuracy: 32.267, offsetSec: 24 },
//     { lat: 9.9238692, lng: 78.1487574, speed: 1.1, accuracy: 5.784, offsetSec: 46 },
//     { lat: 9.9239567, lng: 78.1492762, speed: 6.04, accuracy: 9.116, offsetSec: 61 },
//     { lat: 9.9234875, lng: 78.1496975, speed: 4.94, accuracy: 11.643, offsetSec: 76 },
//     { lat: 9.9226245, lng: 78.1498475, speed: 7.0, accuracy: 17.478, offsetSec: 91 },
//     { lat: 9.9215546, lng: 78.1495402, speed: 3.57, accuracy: 4.517, offsetSec: 106 },
//     { lat: 9.9210000, lng: 78.1495014, speed: 4.7, accuracy: 4.235, offsetSec: 121 },
//     { lat: 9.9203832, lng: 78.1493961, speed: 7.18, accuracy: 8.578, offsetSec: 136 },
//     { lat: 9.9192686, lng: 78.1494870, speed: 4.88, accuracy: 4.742, offsetSec: 151 },
//     { lat: 9.9185098, lng: 78.1497623, speed: 3.18, accuracy: 4.837, offsetSec: 166 },
//     { lat: 9.9181529, lng: 78.1495838, speed: 3.91, accuracy: 5.375, offsetSec: 181 },
//     { lat: 9.9177285, lng: 78.1506807, speed: 2.97, accuracy: 20.226, offsetSec: 196 },
//     { lat: 9.9177092, lng: 78.1504478, speed: 2.68, accuracy: 16.646, offsetSec: 211 },
//     { lat: 9.9176285, lng: 78.1505608, speed: 1.71, accuracy: 5.921, offsetSec: 226 },
//     { lat: 9.9174287, lng: 78.1506722, speed: 1.86, accuracy: 8.764, offsetSec: 241 },
//     { lat: 9.9168758, lng: 78.1512222, speed: 2.57, accuracy: 165.489, offsetSec: 271 }, // bad-accuracy outlier, should be rejected
//     { lat: 9.9163134, lng: 78.1514205, speed: 3.92, accuracy: 17.36, offsetSec: 286 },
//     { lat: 9.9160254, lng: 78.1519971, speed: 5.73, accuracy: 16.733, offsetSec: 301 },
//     { lat: 9.9156647, lng: 78.1527410, speed: 2.12, accuracy: 3.994, offsetSec: 316 },
// ];


// const fakeReq = {
//     body: { openingOdometer: null, closingOdometer: null },
//     user: { _id: "6b13c0b8a5b49e87d29905f4", role: "driver", schoolId: "69ff1f25efd3c8c6f783243d" }, // adjust shape if createAuditLog expects more
// } as any;

// const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// export async function simulateTrip(opts: {
//     busId: string;
//     driverId: string;
//     callerSchoolId: string;
//     speedUp?: number; // e.g. 10 = run 10x faster than real timestamps
// }) {
//     const speedUp = opts.speedUp ?? 10;

//     // 1. Start the trip for real using your existing start-trip function
//     // const trip = await coreTripStart({ busId: opts.busId, driverId: opts.driverId, schoolId: opts.callerSchoolId });
//     // const tripId = trip._id.toString();
//     const tripId = "6b1e1dd7e9c2556e4a463957";

//     console.log(`[simulator] trip started: ${tripId}`);

//     let lastOffset = 0;
//     for (const p of RECORDED_PINGS) {
//         const waitMs = ((p.offsetSec - lastOffset) * 1000) / speedUp;
//         if (waitMs > 0) await sleep(waitMs);
//         lastOffset = p.offsetSec;

//         await handleLocationPing({
//             tripId,
//             busId: opts.busId,
//             lat: p.lat,
//             lng: p.lng,
//             speed: p.speed,
//             accuracy: p.accuracy,
//             timestamp: new Date().toISOString(),
//             callerSchoolId: opts.callerSchoolId,
//         });

//         console.log(`[simulator] ping sent (acc=${p.accuracy}m)`);
//     }

//     // 2. End the trip using your existing end-trip function
//     // await endTrip({ tripId });
//     console.log(`[simulator] trip ended: ${tripId}`);

//     // 3. Fetch and print the result so you can eyeball trackedKm
//     // const finalTrip = await DailyTripLogModel.findById(tripId);
//     // console.log("[simulator] final trackedKm:", finalTrip.trackedKm);
//     // console.log("[simulator] final lastTrackedPoint:", finalTrip.lastTrackedPoint);


//     await closeTripCore(tripId, fakeReq, "manual");
//     console.log(`[simulator] trip ended via closeTripCore: ${tripId}`);
// }


// // npx tsx src/controllers/New_Controllers/transport_controller/runTripSimulator.ts