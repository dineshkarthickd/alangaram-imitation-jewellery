import { adminDb, firebaseProjectId } from './firebaseAdmin.js';
import { verifyFirebaseIdToken } from './verifyIdToken.js';

export async function requireUser(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    console.error('Auth failed: Missing or invalid Authorization header');
    const err = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }

  const idToken = authHeader.split('Bearer ')[1]?.trim();
  if (!idToken) {
    console.error('Auth failed: Empty Bearer token');
    const err = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }

  if (!firebaseProjectId) {
    console.error('Auth failed: Firebase project ID not configured');
    const err = new Error('Internal server error');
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
    const err = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }
}

export async function requireAdmin(req) {
  const decoded = await requireUser(req);

  if (!adminDb) {
    console.error('Admin check failed: Firebase Admin DB not initialized');
    const err = new Error('Service temporarily unavailable');
    err.status = 500;
    throw err;
  }

  if (!decoded.email || decoded.email_verified !== true) {
    console.error('Admin check failed: Missing or unverified email for uid:', decoded.uid);
    const err = new Error('Forbidden');
    err.status = 403;
    throw err;
  }

  const adminsSnap = await adminDb.collection('settings').doc('admins').get();
  if (!adminsSnap.exists) {
    console.error('Admin check failed: Admins settings document not found');
    const err = new Error('Forbidden');
    err.status = 403;
    throw err;
  }

  const adminData = adminsSnap.data();
  const allowedEmails = adminData?.emails || [];
  const lowerEmails = Array.isArray(allowedEmails) ? allowedEmails.map(e => String(e).toLowerCase()) : [];

  if (!lowerEmails.includes(decoded.email.toLowerCase())) {
    console.error('Admin check failed: Email not in admin allowlist:', decoded.email);
    const err = new Error('Forbidden');
    err.status = 403;
    throw err;
  }

  return decoded;
}
