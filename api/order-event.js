import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_lib/firebaseAdmin.js';
import { requireUser } from './_lib/auth.js';
import { sendTelegramIssueAlert } from './_lib/notify.js';
import { isValidId } from './_lib/validation.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let decoded;
  try {
    decoded = await requireUser(req);
  } catch (err) {
    return res.status(err.status || 401).json({ error: err.message || 'Unauthorized' });
  }

  if (!adminDb) {
    console.error('order-event: adminDb is not initialized');
    return res.status(500).json({ error: 'Service temporarily unavailable' });
  }

  const { firebase_order_id, event, detail } = req.body || {};

  if (!isValidId(firebase_order_id) || typeof event !== 'string' || !event) {
    return res.status(400).json({ error: 'Valid firebase_order_id and event are required' });
  }

  const allowedEvents = ['payment_failed', 'checkout_closed', 'verification_failed'];
  if (!allowedEvents.includes(event)) {
    return res.status(400).json({ error: 'Invalid event type' });
  }

  const orderRef = adminDb.collection('orders').doc(firebase_order_id);

  try {
    let shouldAlert = false;
    let alertDetail = detail;
    let orderData = null;

    await adminDb.runTransaction(async (transaction) => {
      const orderDoc = await transaction.get(orderRef);
      if (!orderDoc.exists) {
        const error = new Error('Order not found');
        error.status = 404;
        throw error;
      }

      orderData = { id: orderDoc.id, ...orderDoc.data() };

      if (orderData.userId !== decoded.uid) {
        const error = new Error('Forbidden: order does not belong to user');
        error.status = 403;
        throw error;
      }

      // If the order already has a transactionId or status 'Order Confirmed', record nothing and send NO alert.
      if (orderData.transactionId || orderData.status === 'Order Confirmed') {
        return;
      }
      const updates = {};
      const existingAlerts = Array.isArray(orderData.alertsSent) ? orderData.alertsSent : [];

      if (event === 'payment_failed') {
        // Record only, send NO alert so a subsequent successful retry does not trigger contradictory alerts
        if (detail) {
          updates.failureReason = detail;
        }
      } else if (event === 'checkout_closed') {
        if (orderData.status === 'Pending Payment') {
          updates.status = 'Payment Cancelled';
          orderData.status = 'Payment Cancelled';
        }
        if (orderData.failureReason) {
          alertDetail = detail
            ? `${detail} (Last failure: ${orderData.failureReason})`
            : orderData.failureReason;
        }
        const hasPaymentAttempt =
          (Array.isArray(orderData.razorpayOrderIds) && orderData.razorpayOrderIds.length > 0) ||
          Boolean(orderData.razorpayOrderId);
        if (hasPaymentAttempt && !existingAlerts.includes('checkout_closed') && !existingAlerts.includes('payment_failed')) {
          updates.alertsSent = FieldValue.arrayUnion(event);
          shouldAlert = true;
        }
      } else if (event === 'verification_failed') {
        if (detail) {
          updates.verificationError = detail;
        }
        if (!existingAlerts.includes(event)) {
          updates.alertsSent = FieldValue.arrayUnion(event);
          shouldAlert = true;
        }
      }

      if (Object.keys(updates).length > 0) {
        transaction.update(orderRef, updates);
      }
    });

    if (orderData?.transactionId || orderData?.status === 'Order Confirmed') {
      return res.status(200).json({ success: true, ignored: true, reason: 'Order already confirmed' });
    }

    if (shouldAlert && orderData) {
      try {
        await sendTelegramIssueAlert(orderData, event, alertDetail);
      } catch (alertErr) {
        console.error('Failed to send telegram issue alert in order-event:', alertErr);
      }
    }

    return res.status(200).json({ success: true, event });
  } catch (err) {
    console.error('Error handling order-event:', err);
    const status = err.status || 500;
    return res.status(status).json({
      error: status < 500 ? (err.message || 'Request failed') : 'Internal server error'
    });
  }
}
