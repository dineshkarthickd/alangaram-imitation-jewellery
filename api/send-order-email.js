import { adminDb } from './_lib/firebaseAdmin.js';
import { requireAdmin } from './_lib/auth.js';
import { sendOrderEmail } from './_lib/notify.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  if (!adminDb) {
    return res.status(500).json({ error: 'Database unavailable' });
  }

  try {
    await requireAdmin(req);
  } catch (err) {
    return res.status(err.status || 401).json({ error: err.message });
  }

  const { firebase_order_id } = req.body || {};
  if (!firebase_order_id) {
    return res.status(400).json({ error: 'Missing firebase_order_id' });
  }

  try {
    const orderDoc = await adminDb.collection('orders').doc(firebase_order_id).get();
    if (!orderDoc.exists) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const orderData = { ...orderDoc.data(), id: orderDoc.id };
    await sendOrderEmail(orderData);
    return res.status(200).json({ success: true, message: 'Receipt resent successfully' });
  } catch (error) {
    console.error('Resend email error:', error);
    return res.status(500).json({ error: 'Failed to send email receipt' });
  }
}
