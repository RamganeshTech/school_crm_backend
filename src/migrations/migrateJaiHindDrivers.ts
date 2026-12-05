// // 
// import mongoose from 'mongoose';
// import bcrypt from 'bcrypt';
// // import UserModel from '../models/New_Model/UserModel/userModel.model';
// // import { DriverModel } from '../models/New_Model/transport_model/driver.model';
// import dotenv from 'dotenv';
// import { DriverModel } from '../models/New_Model/transport_model/driver.model.js';
// import UserModel from '../models/New_Model/UserModel/userModel.model.js';

// dotenv.config();

// const SCHOOL_ID = '6942923ab194c60dc810cc6b';
// const SCHOOL_CODE = 'SCH-001-0729';

// function buildCredentials(fullName: string) {
//     // const firstWord = fullName.trim().split(/\s+/)[0];
//         const firstWord = fullName.trim().split(/\s+/)[0] ?? '';

//     const emailLocal = firstWord.toLowerCase().trim();
//     const email = `${emailLocal}@gmail.com`;

//     const passwordBase = firstWord.charAt(0).toUpperCase() + firstWord.slice(1).toLowerCase();
//     const password = `${passwordBase}@123`;

//     return { email, password };
// }

// async function migrateJaiHindDrivers() {
//     const drivers = await DriverModel.find({ schoolId: SCHOOL_ID });

//     console.log(`Found ${drivers.length} drivers for school ${SCHOOL_ID}`);

//     const results: any[] = [];

//     for (const driver of drivers) {
//         if (driver?.userId) {
//             console.log(`Skipping ${driver.name} — already linked to userId ${driver.userId}`);
//             results.push({ driver: driver.name, status: 'skipped', reason: 'already linked' });
//             continue;
//         }

//         const fullName = (driver.name || '').trim();
//         const phone = (driver.phone || '').trim();
//         const { email, password } = buildCredentials(fullName);

//         const existingUser = await UserModel.findOne({ email });
//         if (existingUser) {
//             console.log(`Skipping ${fullName} — user with email ${email} already exists`);
//             results.push({ driver: fullName, status: 'skipped', reason: 'email exists' });
//             continue;
//         }

//         const hashedPassword = await bcrypt.hash(password, 10);

//         const newUser = await UserModel.create({
//             userName: fullName,
//             email,
//             password: hashedPassword,
//             phoneNo: phone,
//             busId: driver.assignedBusId,
//             role: 'driver',
//             schoolCode: SCHOOL_CODE,
//             schoolId: SCHOOL_ID
//         });

//         driver.userId = newUser._id;
//         await driver.save();

//         console.log(`Created user for ${fullName} -> email: ${email}`);
//         results.push({ driver: fullName, status: 'created', email, userId: newUser._id });
//     }

//     console.log('Migration summary:', results);
//     return results;
// }

// (async () => {
//     try {
//         await mongoose.connect(process.env.MONGODB_CONNECTIONSTRING as string); // confirm this env var name
//         console.log('Connected to DB');

//         await migrateJaiHindDrivers();

//         console.log('Migration complete');
//     } catch (err) {
//         console.error('Migration failed:', err);
//     } finally {
//         await mongoose.disconnect();
//         process.exit(0);
//     }
// })();