import crypto from 'crypto';
import { requireAdmin } from './_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    await requireAdmin(req);
  } catch (err) {
    return res.status(err.status || 401).json({ error: err.message });
  }

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    console.error("Missing Cloudinary configuration (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET)");
    return res.status(500).json({ error: 'Cloudinary configuration error' });
  }

  const timestamp = Math.round(new Date().getTime() / 1000);
  const folder = 'products';

  const paramsToSign = { folder, timestamp };
  const sortedKeys = Object.keys(paramsToSign).sort();
  const serialized = sortedKeys.map(key => `${key}=${paramsToSign[key]}`).join('&');
  const signature = crypto.createHash('sha1').update(serialized + apiSecret).digest('hex');

  return res.status(200).json({
    timestamp,
    signature,
    apiKey,
    cloudName,
    folder
  });
}
