import crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_lib/firebaseAdmin.js';
import { requireUser } from './_lib/auth.js';
import { sendOrderEmail, sendTelegramOrderAlert } from './_lib/notify.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  let decoded;
  try {
    decoded = await requireUser(req);
  } catch (err) {
    return res.status(err.status || 401).json({ error: err.message });
  }

  if (!adminDb) {
    return res.status(500).json({ error: 'Database unavailable' });
  }

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, firebase_order_id } = req.body || {};

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !firebase_order_id) {
    return res.status(400).json({ error: 'Missing required payment verification fields' });
  }

  try {
    // 1. Check HMAC signature with crypto.timingSafeEqual on equal-length buffers
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      console.error("Missing RAZORPAY_KEY_SECRET");
      return res.status(500).json({ error: 'Payment gateway configuration error' });
    }

    const generated_signature = crypto
      .createHmac('sha256', secret)
      .update(razorpay_order_id + "|" + razorpay_payment_id)
      .digest('hex');

    const generatedBuf = Buffer.from(generated_signature, 'utf8');
    const signatureBuf = Buffer.from(razorpay_signature, 'utf8');

    if (generatedBuf.length !== signatureBuf.length || !crypto.timingSafeEqual(generatedBuf, signatureBuf)) {
      return res.status(400).json({ error: 'Invalid payment signature. Payment forged.' });
    }

    // 2. Fetch Razorpay payment details to verify amount, order_id, and status
    let paymentData = null;
    const key_id = process.env.RAZORPAY_KEY_ID;
    if (key_id && secret) {
      try {
        const rzpPayRes = await fetch(`https://api.razorpay.com/v1/payments/${razorpay_payment_id}`, {
          headers: {
            'Authorization': 'Basic ' + Buffer.from(key_id + ':' + secret).toString('base64')
          }
        });
        if (rzpPayRes.ok) {
          paymentData = await rzpPayRes.json();
          if (paymentData.order_id !== razorpay_order_id) {
            return res.status(400).json({ error: 'Payment order_id mismatch' });
          }
          if (paymentData.status !== 'captured' && paymentData.status !== 'authorized') {
            return res.status(400).json({ error: `Payment not captured or authorized (status: ${paymentData.status})` });
          }
        } else {
          console.warn('Could not fetch Razorpay payment for extra verification:', rzpPayRes.status);
        }
      } catch (rzpErr) {
        console.warn('Razorpay payment fetch error:', rzpErr.message);
      }
    }

    // 3. Run transaction to confirm order & adjust stock atomically
    const orderRef = adminDb.collection('orders').doc(firebase_order_id);

    const txResult = await adminDb.runTransaction(async (transaction) => {
      const orderDoc = await transaction.get(orderRef);

      if (!orderDoc.exists) {
        const err = new Error('Order not found');
        err.status = 404;
        throw err;
      }

      const orderData = orderDoc.data();

      if (orderData.userId !== decoded.uid) {
        const err = new Error('Forbidden: You do not own this order');
        err.status = 403;
        throw err;
      }

      if (orderData.razorpayOrderId !== razorpay_order_id) {
        const err = new Error('Payment order mismatch');
        err.status = 400;
        throw err;
      }

      // Check if already processed (idempotent)
      if (orderData.transactionId === razorpay_payment_id) {
        return { success: true, alreadyProcessed: true, order: { ...orderData, id: orderDoc.id } };
      }

      // Treat these statuses as confirmable when orderData.razorpayOrderId === razorpay_order_id
      const CONFIRMABLE_STATUSES = ['Pending Payment', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout'];
      if (!CONFIRMABLE_STATUSES.includes(orderData.status)) {
        const err = new Error(`Order status conflict: '${orderData.status}' is not confirmable`);
        err.status = 409;
        throw err;
      }

      // If Razorpay payment details were fetched, verify amount matches order.totalAmount
      if (paymentData) {
        const expectedPaise = Math.round(orderData.totalAmount * 100);
        if (paymentData.amount !== expectedPaise) {
          const err = new Error('Paid amount does not match order amount');
          err.status = 400;
          throw err;
        }
      }

      // Group product quantities per doc ID
      const items = Array.isArray(orderData.items) ? orderData.items : [];
      const productQtys = new Map();
      for (const item of items) {
        const docId = String(item.productId ?? item.id);
        const qty = Number(item.quantity) || 1;
        productQtys.set(docId, (productQtys.get(docId) || 0) + qty);
      }

      // Read every product doc in transaction
      const productSnaps = new Map();
      for (const docId of productQtys.keys()) {
        const pRef = adminDb.collection('products').doc(docId);
        const pSnap = await transaction.get(pRef);
        productSnaps.set(docId, { ref: pRef, snap: pSnap });
      }

      let stockIssue = false;
      for (const [docId, totalQty] of productQtys.entries()) {
        const { ref: pRef, snap: pSnap } = productSnaps.get(docId);
        if (pSnap.exists) {
          const currentStock = Number(pSnap.data().stock) || 0;
          if (currentStock < totalQty) {
            stockIssue = true;
          }
          const updatedStock = Math.max(0, currentStock - totalQty);
          transaction.update(pRef, { stock: updatedStock });
        } else {
          stockIssue = true;
        }
      }

      const updatePayload = {
        status: 'Order Confirmed',
        transactionId: razorpay_payment_id,
        paidAt: FieldValue.serverTimestamp()
      };

      if (stockIssue) {
        updatePayload.stockIssue = true;
      }

      transaction.update(orderRef, updatePayload);

      return {
        success: true,
        alreadyProcessed: false,
        order: { ...orderData, ...updatePayload, id: orderDoc.id }
      };
    });

    if (txResult.alreadyProcessed) {
      return res.status(200).json({ success: true, alreadyProcessed: true });
    }

    // 4. Send email & Telegram alert on first confirmation using Promise.allSettled
    await Promise.allSettled([
      sendOrderEmail(txResult.order).catch(err => console.error("Email notification error:", err)),
      sendTelegramOrderAlert(txResult.order).catch(err => console.error("Telegram notification error:", err))
    ]);

    return res.status(200).json({ success: true, message: 'Payment verified and order confirmed.' });

  } catch (error) {
    console.error('Payment verification error:', error);
    const status = error.status || 500;
    return res.status(status).json({ error: error.message || 'Internal server error during payment verification.' });
  }
}
