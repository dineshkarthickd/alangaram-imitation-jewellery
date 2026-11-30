import crypto from 'crypto';
import { adminDb } from './_lib/firebaseAdmin.js';
import { confirmOrder } from './_lib/confirmOrder.js';
import { sendTelegramIssueAlert } from './_lib/notify.js';

async function getRawBody(req) {
  if (req.rawBody) {
    return Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(req.rawBody, 'utf-8');
  }
  if (Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return Buffer.from(req.body, 'utf-8');
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error("Missing RAZORPAY_WEBHOOK_SECRET in environment variables");
    return res.status(500).json({ error: 'Webhook secret not configured' });
  }

  let rawBodyBuf;
  try {
    rawBodyBuf = await getRawBody(req);
  } catch (err) {
    console.error("Failed to read raw body:", err);
    return res.status(400).json({ error: 'Failed to read request body' });
  }

  const signature = req.headers['x-razorpay-signature'];
  if (!signature) {
    return res.status(400).json({ error: 'Missing X-Razorpay-Signature header' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBodyBuf)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  const sigBuf = Buffer.from(signature, 'utf8');

  if (expectedBuf.length !== sigBuf.length || !crypto.timingSafeEqual(expectedBuf, sigBuf)) {
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  let payload;
  try {
    payload = JSON.parse(rawBodyBuf.toString('utf-8'));
  } catch (err) {
    console.error("Failed to parse JSON body:", err);
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }

  const event = payload.event;
  const paymentEntity = payload.payload?.payment?.entity;
  const orderEntity = payload.payload?.order?.entity;

  const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
  const razorpayPaymentId = paymentEntity?.id;
  let firebaseOrderId = paymentEntity?.notes?.firebase_order_id || orderEntity?.notes?.firebase_order_id;

  // Fallback to querying orders where razorpayOrderIds array-contains or razorpayOrderId ==
  if (!firebaseOrderId && razorpayOrderId && adminDb) {
    try {
      const qSnap = await adminDb.collection('orders').where('razorpayOrderIds', 'array-contains', razorpayOrderId).limit(1).get();
      if (!qSnap.empty) {
        firebaseOrderId = qSnap.docs[0].id;
      } else {
        const legacySnap = await adminDb.collection('orders').where('razorpayOrderId', '==', razorpayOrderId).limit(1).get();
        if (!legacySnap.empty) {
          firebaseOrderId = legacySnap.docs[0].id;
        }
      }
    } catch (dbErr) {
      console.warn("Could not query order by razorpayOrderId:", dbErr.message);
    }
  }

  console.log(`Razorpay Webhook received event '${event}' for Razorpay order '${razorpayOrderId}', Firebase order '${firebaseOrderId}'`);

  if (event === 'payment.captured' || event === 'order.paid') {
    if (firebaseOrderId && razorpayOrderId && razorpayPaymentId) {
      try {
        await confirmOrder({
          firebaseOrderId,
          razorpayOrderId,
          razorpayPaymentId,
          paidAmountPaise: paymentEntity?.amount || orderEntity?.amount_paid,
          source: 'webhook'
        });
        console.log(`Order ${firebaseOrderId} confirmed via webhook.`);
      } catch (confErr) {
        console.error(`Failed to confirm order ${firebaseOrderId} via webhook:`, confErr.message);
      }
    } else {
      console.warn(`Webhook ${event} received but missing identifiers: firebaseOrderId=${firebaseOrderId}, razorpayOrderId=${razorpayOrderId}, razorpayPaymentId=${razorpayPaymentId}`);
    }
  } else if (event === 'payment.failed') {
    if (firebaseOrderId && adminDb) {
      try {
        const orderRef = adminDb.collection('orders').doc(firebaseOrderId);
        const orderDoc = await orderRef.get();
        if (orderDoc.exists) {
          const orderData = { ...orderDoc.data(), id: orderDoc.id };
          if (orderData.status === 'Pending Payment') {
            const failReason = paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed';
            await orderRef.update({ failureReason: failReason });
            
            // Check if alert already sent
            const alertsSent = Array.isArray(orderData.alertsSent) ? orderData.alertsSent : [];
            if (!alertsSent.includes('payment_failed')) {
              await orderRef.update({
                alertsSent: [...alertsSent, 'payment_failed']
              });
              await sendTelegramIssueAlert(orderData, 'payment_failed', failReason);
            }
          }
        }
      } catch (failErr) {
        console.error("Error processing payment.failed webhook event:", failErr.message);
      }
    }
  }

  // Always return 200 once signature is valid
  return res.status(200).json({ received: true });
}
