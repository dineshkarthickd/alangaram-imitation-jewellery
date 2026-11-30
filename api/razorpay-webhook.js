import crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_lib/firebaseAdmin.js';
import { confirmOrder } from './_lib/confirmOrder.js';
import { sendTelegramIssueAlert } from './_lib/notify.js';

async function getRawBody(req) {
  if (req.rawBody) {
    return Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(req.rawBody, 'utf-8');
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf-8') : chunk);
  }
  const streamBuf = Buffer.concat(chunks);

  if (streamBuf.length > 0) {
    return streamBuf;
  }

  if (Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return Buffer.from(req.body, 'utf-8');
  }

  return streamBuf;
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
      let paymentApiData;
      try {
        const keyId = process.env.RAZORPAY_KEY_ID;
        const keySecret = process.env.RAZORPAY_KEY_SECRET;
        if (!keyId || !keySecret) {
          console.error("Missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET in environment");
          return res.status(200).json({ received: true });
        }
        const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const rzpRes = await fetch(`https://api.razorpay.com/v1/payments/${razorpayPaymentId}`, {
          headers: { Authorization: authHeader }
        });
        if (!rzpRes.ok) {
          const errText = await rzpRes.text().catch(() => '');
          console.error(`Razorpay API call failed for payment ${razorpayPaymentId} (status ${rzpRes.status}):`, errText);
          if (rzpRes.status >= 500) {
            return res.status(500).json({ error: `Razorpay API error: ${rzpRes.status}` });
          }
          return res.status(200).json({ received: true });
        }
        paymentApiData = await rzpRes.json();
      } catch (apiErr) {
        console.error(`Razorpay payment fetch threw error for ${razorpayPaymentId}:`, apiErr.message);
        return res.status(500).json({ error: 'Razorpay API network error' });
      }

      if (paymentApiData.status !== 'captured' || paymentApiData.order_id !== razorpayOrderId) {
        console.warn(`Payment ${razorpayPaymentId} verification failed: status='${paymentApiData.status}', order_id='${paymentApiData.order_id}' (expected captured and ${razorpayOrderId})`);
        return res.status(200).json({ received: true });
      }

      try {
        await confirmOrder({
          firebaseOrderId,
          razorpayOrderId,
          razorpayPaymentId,
          paidAmountPaise: paymentApiData.amount,
          source: 'webhook'
        });
        console.log(`Order ${firebaseOrderId} confirmed via webhook.`);
      } catch (confErr) {
        console.error(`Failed to confirm order ${firebaseOrderId} via webhook:`, confErr.message);
        if (confErr.status === 409 && paymentApiData.status === 'captured') {
          try {
            const orderRef = adminDb.collection('orders').doc(firebaseOrderId);
            const extraPaymentItem = {
              paymentId: razorpayPaymentId,
              amount: paymentApiData.amount / 100,
              at: new Date().toISOString()
            };
            await orderRef.update({
              extraPayments: FieldValue.arrayUnion(extraPaymentItem)
            });
            const freshDoc = await orderRef.get();
            const freshOrder = { ...freshDoc.data(), id: freshDoc.id };
            const paidRupees = paymentApiData.amount / 100;
            await sendTelegramIssueAlert(
              freshOrder,
              'extra_payment',
              `Customer paid ₹${paidRupees} again (${razorpayPaymentId}). Refund in Razorpay.`
            );
          } catch (extraErr) {
            console.error("Failed recording extra payment in webhook:", extraErr.message);
          }
          return res.status(200).json({ received: true });
        }

        if (!confErr.status || confErr.status >= 500) {
          return res.status(500).json({ error: confErr.message || 'Internal server error confirming order' });
        }

        return res.status(200).json({ received: true });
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
