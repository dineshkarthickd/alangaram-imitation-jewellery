import crypto from 'node:crypto';

// Verifies Firebase Auth ID tokens without `firebase-admin/auth`.
// `firebase-admin/auth` loads jwks-rsa, which require()s the ESM-only `jose`
// package, and the Vercel Node runtime crashes on that (ERR_REQUIRE_ESM).
// This performs the same checks documented by Firebase:
// https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library

const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_SECONDS = 300;

let certCache = { certs: null, expiresAt: 0 };
let lastForceRefreshAt = 0;

async function getGoogleCerts() {
  if (certCache.certs && Date.now() < certCache.expiresAt) {
    return certCache.certs;
  }
  let res;
  try {
    res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(5000) });
  } catch (fetchErr) {
    const err = new Error(`Could not fetch Firebase token certificates: ${fetchErr.message}`);
    err.status = 503;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`Could not fetch Firebase token certificates (HTTP ${res.status})`);
    err.status = 503;
    throw err;
  }
  let certs;
  try {
    certs = await res.json();
  } catch (parseErr) {
    const err = new Error(`Could not parse Firebase token certificates: ${parseErr.message}`);
    err.status = 503;
    throw err;
  }
  const maxAge = Number((res.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1]);
  certCache = {
    certs,
    expiresAt: Date.now() + (Number.isFinite(maxAge) && maxAge > 0 ? maxAge * 1000 : 60 * 60 * 1000)
  };
  return certs;
}

function decodeSegment(segment) {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

export async function verifyFirebaseIdToken(idToken, projectId) {
  if (!projectId) {
    throw new Error('Firebase project ID is not configured');
  }

  const parts = String(idToken).split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }

  const header = decodeSegment(parts[0]);
  const payload = decodeSegment(parts[1]);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unexpected token algorithm or missing key ID');
  }

  let certs = await getGoogleCerts();
  if (!certs[header.kid]) {
    const nowMs = Date.now();
    if (nowMs - lastForceRefreshAt >= 60 * 1000) {
      // Google may have rotated keys since we cached them; refresh at most once per 60 seconds.
      lastForceRefreshAt = nowMs;
      certCache = { certs: null, expiresAt: 0 };
      certs = await getGoogleCerts();
    }
  }
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Token signed with an unknown key');
  }

  const signatureValid = crypto
    .createVerify('RSA-SHA256')
    .update(`${parts[0]}.${parts[1]}`)
    .verify(cert, Buffer.from(parts[2], 'base64url'));
  if (!signatureValid) {
    throw new Error('Invalid token signature');
  }

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) throw new Error('Token audience mismatch');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('Token issuer mismatch');
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) throw new Error('Invalid token subject');
  if (typeof payload.exp !== 'number' || payload.exp <= now) throw new Error('Token expired');
  if (typeof payload.iat !== 'number' || payload.iat > now + CLOCK_SKEW_SECONDS) throw new Error('Token issued in the future');
  if (typeof payload.auth_time === 'number' && payload.auth_time > now + CLOCK_SKEW_SECONDS) {
    throw new Error('Token auth_time is in the future');
  }

  return { ...payload, uid: payload.sub };
}
