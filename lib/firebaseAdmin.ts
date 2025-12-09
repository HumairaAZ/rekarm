// lib/firebaseAdmin.ts
import * as admin from "firebase-admin";

let app: admin.app.App;

if (!admin.apps.length) {
  const serviceKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

  if (!serviceKey) {
    throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_KEY env variable");
  }

  const parsed = JSON.parse(serviceKey);

  app = admin.initializeApp({
    credential: admin.credential.cert(parsed),
  });
} else {
  app = admin.app();
}

export const adminDb = admin.firestore();
export const adminAuth = admin.auth();

// 👇 this is what your webhook files need
export const adminFieldValue = admin.firestore.FieldValue;
