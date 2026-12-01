import crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_lib/firebaseAdmin.js';
import { requireUser } from './_lib/auth.js';
import { confirmOrder } from './_lib/confirmOrder.js';
import { sendTelegramIssueAlert } from './_lib/notify.js';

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

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, firebase_order_id } = req.body || {};

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !firebase_order_id) {
    return res.status(400).json({ error: 'Missing required payment verification fields' });
  }

  try {
    // 1. Check HMAC signature with crypto.timingSafeEqual on equal-length buffers
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      console.error("Missing RAZORPAY_KEY_SECRET");
      return res.status(500).json({ error: 'Payment service unavailable' });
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

    // 3. Confirm order using shared helper
    const result = await confirmOrder({
      firebaseOrderId: firebase_order_id,
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      paidAmountPaise: paymentData ? paymentData.amount : undefined,
      source: 'client-verify',
      expectedUserId: decoded.uid
    });

    if (result.alreadyProcessed) {
      return res.status(200).json({ success: true, alreadyProcessed: true });
    }

    return res.status(200).json({ success: true, message: 'Payment verified and order confirmed.' });

  } catch (error) {
    console.error('Payment verification error:', error);
    if (error.status === 409) {
      try {
        const orderRef = adminDb?.collection('orders').doc(firebase_order_id);
        if (orderRef) {
          const extraPaymentItem = {
            paymentId: razorpay_payment_id,
            amount: paymentData?.amount ? (paymentData.amount / 100) : 0,
            at: new Date().toISOString()
          };
          await orderRef.update({
            extraPayments: FieldValue.arrayUnion(extraPaymentItem)
          });
          const freshDoc = await orderRef.get();
          const freshOrder = { ...freshDoc.data(), id: freshDoc.id };
          const paidRupees = paymentData?.amount ? (paymentData.amount / 100) : (freshOrder.totalAmount || 0);
          await sendTelegramIssueAlert(
            freshOrder,
            'extra_payment',
            `Customer paid ₹${paidRupees} again (${razorpay_payment_id}). Refund in Razorpay.`
          );
        }
      } catch (extraErr) {
        console.error("Failed recording extra payment in verify-payment:", extraErr.message);
      }
    }
    const status = error.status || 500;
    return res.status(status).json({
      error: status < 500 ? (error.message || 'Verification failed') : 'Internal server error'
    });
  }
}
