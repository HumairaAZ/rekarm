// lib/firebaseAdmin.ts
import * as admin from "firebase-admin";

let app: admin.app.App;

if (!admin.apps.length) {
  const saJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

  if (!saJson) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY env missing");
  }

  const serviceAccount = JSON.parse(saJson);

  app = admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
} else {
  app = admin.app();
}

export const adminDb = admin.firestore();
export const adminFieldValue = admin.firestore.FieldValue;
export const adminAuth = admin.auth();
