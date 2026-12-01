import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_lib/firebaseAdmin.js';
import { requireAdmin } from './_lib/auth.js';
import { confirmOrder } from './_lib/confirmOrder.js';
import { isValidId } from './_lib/validation.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  if (!adminDb) {
    return res.status(500).json({ error: 'Database unavailable' });
  }

  let adminUser;
  try {
    adminUser = await requireAdmin(req);
  } catch (err) {
    return res.status(err.status || 401).json({ error: err.message });
  }

  const { firebase_order_id, razorpay_payment_id } = req.body || {};

  if (!isValidId(firebase_order_id) || typeof razorpay_payment_id !== 'string') {
    return res.status(400).json({ error: 'Valid firebase_order_id and razorpay_payment_id are required' });
  }

  const paymentId = razorpay_payment_id.trim();
  if (!isValidId(paymentId) || !paymentId.startsWith('pay_')) {
    return res.status(400).json({ error: 'Invalid Razorpay payment ID. Must start with "pay_"' });
  }

  try {
    const key_id = process.env.RAZORPAY_KEY_ID;
    const key_secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key_id || !key_secret) {
      console.error('admin-confirm-payment: Missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET');
      return res.status(500).json({ error: 'Payment service unavailable' });
    }

    // 1. Fetch the order from Firestore
    const orderRef = adminDb.collection('orders').doc(firebase_order_id);
    const orderDoc = await orderRef.get();
    if (!orderDoc.exists) {
      return res.status(404).json({ error: 'Order not found' });
    }
    const orderData = orderDoc.data();

    // 2. Fetch the payment from Razorpay
    const authHeader = 'Basic ' + Buffer.from(`${key_id}:${key_secret}`).toString('base64');
    const paymentRes = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, {
      headers: { Authorization: authHeader },
      signal: AbortSignal.timeout(8000)
    });

    if (!paymentRes.ok) {
      const errBody = await paymentRes.text();
      console.error('Razorpay payment fetch failed:', paymentRes.status, errBody);
      return res.status(paymentRes.status >= 500 ? 502 : 400).json({
        error: `Failed to fetch payment details from Razorpay (${paymentRes.status})`
      });
    }

    const payment = await paymentRes.json();

    if (payment.status !== 'captured') {
      return res.status(400).json({
        error: `Payment status is '${payment.status}'. Only 'captured' payments can be confirmed.`
      });
    }

    // Check that payment order matches order's Razorpay order IDs
    const orderMatches = 
      (Array.isArray(orderData.razorpayOrderIds) && orderData.razorpayOrderIds.includes(payment.order_id)) ||
      orderData.razorpayOrderId === payment.order_id;

    if (!orderMatches) {
      return res.status(400).json({
        error: `Payment order ID '${payment.order_id}' does not match this order's Razorpay order ID.`
      });
    }

    // 3. Confirm order through confirmOrder (reduces stock, notifies via email & telegram)
    const confirmResult = await confirmOrder({
      firebaseOrderId: firebase_order_id,
      razorpayOrderId: payment.order_id,
      razorpayPaymentId: paymentId,
      paidAmountPaise: payment.amount,
      source: 'manual-admin'
    });

    if (confirmResult.alreadyProcessed) {
      return res.status(200).json({
        success: true,
        alreadyPaid: true
      });
    }

    // 4. Record manual verification details and append to statusHistory
    const adminEmail = adminUser.email || 'admin';
    await orderRef.update({
      manuallyVerified: true,
      verifiedBy: adminEmail,
      updatedAt: FieldValue.serverTimestamp(),
      statusHistory: FieldValue.arrayUnion({
        status: 'Order Confirmed',
        at: new Date().toISOString(),
        by: adminEmail,
        note: `Manually verified with payment ID ${paymentId}`
      })
    });

    return res.status(200).json({
      success: true,
      message: 'Order marked as paid manually',
      confirmResult
    });
  } catch (error) {
    console.error('admin-confirm-payment error:', error);
    const status = error.status || 500;
    return res.status(status).json({
      error: status < 500 ? (error.message || 'Request failed') : 'Internal server error'
    });
  }
}
