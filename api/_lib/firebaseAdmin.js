import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// Do NOT import 'firebase-admin/auth' here: it loads jwks-rsa -> jose (ESM-only),
// which crashes every function on Vercel with ERR_REQUIRE_ESM.
// ID tokens are verified in ./verifyIdToken.js instead.

let adminDb = null;
let firebaseProjectId = process.env.VITE_FIREBASE_PROJECT_ID || null;

try {
  if (!getApps().length) {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
      firebaseProjectId = serviceAccount.project_id || firebaseProjectId;
      initializeApp({
        credential: cert(serviceAccount)
      });
    } else {
      console.error("FIREBASE_SERVICE_ACCOUNT_KEY is missing in environment variables.");
    }
  }

  if (getApps().length) {
    adminDb = getFirestore();
  }
} catch (error) {
  console.error("Firebase Admin initialization error (check FIREBASE_SERVICE_ACCOUNT_KEY):", error);
  adminDb = null;
}

export { adminDb, firebaseProjectId };
