import { adminDb, firebaseProjectId } from './firebaseAdmin.js';
import { verifyFirebaseIdToken } from './verifyIdToken.js';

export async function requireUser(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    const err = new Error('Unauthorized: Missing or invalid Authorization header');
    err.status = 401;
    throw err;
  }

  const idToken = authHeader.split('Bearer ')[1]?.trim();
  if (!idToken) {
    const err = new Error('Unauthorized: Empty Bearer token');
    err.status = 401;
    throw err;
  }

  if (!firebaseProjectId) {
    const err = new Error('Internal Server Error: Firebase project ID not configured');
    err.status = 500;
    throw err;
  }

  try {
    const decoded = await verifyFirebaseIdToken(idToken, firebaseProjectId);
    return decoded;
  } catch (verifyError) {
    console.error('ID Token verification failed:', verifyError.message);
    if (verifyError.status === 503) {
      const err = new Error('Service temporarily unavailable');
      err.status = 503;
      throw err;
    }
    const err = new Error('Unauthorized: Invalid or expired token');
    err.status = 401;
    throw err;
  }
}

export async function requireAdmin(req) {
  const decoded = await requireUser(req);

  if (!adminDb) {
    const err = new Error('Internal Server Error: Firebase Admin DB not initialized');
    err.status = 500;
    throw err;
  }

  if (!decoded.email || decoded.email_verified !== true) {
    const err = new Error('Forbidden: Verified email required');
    err.status = 403;
    throw err;
  }

  const adminsSnap = await adminDb.collection('settings').doc('admins').get();
  if (!adminsSnap.exists) {
    const err = new Error('Forbidden: Admins settings document not found');
    err.status = 403;
    throw err;
  }

  const adminData = adminsSnap.data();
  const allowedEmails = adminData?.emails || [];
  const lowerEmails = Array.isArray(allowedEmails) ? allowedEmails.map(e => String(e).toLowerCase()) : [];

  if (!lowerEmails.includes(decoded.email.toLowerCase())) {
    const err = new Error('Forbidden: Admin access required');
    err.status = 403;
    throw err;
  }

  return decoded;
}
