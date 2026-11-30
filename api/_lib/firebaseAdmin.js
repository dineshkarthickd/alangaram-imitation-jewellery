import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

let adminDb = null;
let adminAuth = null;

try {
  if (!getApps().length) {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
      initializeApp({
        credential: cert(serviceAccount)
      });
    } else {
      console.error("FIREBASE_SERVICE_ACCOUNT_KEY is missing in environment variables.");
    }
  }

  if (getApps().length) {
    adminDb = getFirestore();
    adminAuth = getAuth();
  }
} catch (error) {
  console.error("Firebase Admin initialization error (check FIREBASE_SERVICE_ACCOUNT_KEY):", error);
  adminDb = null;
  adminAuth = null;
}

export { adminDb, adminAuth };
