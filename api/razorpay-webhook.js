import crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_lib/firebaseAdmin.js';
import { confirmOrder, recordExtraPayment } from './_lib/confirmOrder.js';
import { sendTelegramIssueAlert } from './_lib/notify.js';
import { isValidId } from './_lib/validation.js';

const unmatchedCapturedAlerted = new Set();

async function alertUnmatchedCaptured(paymentId, amountPaise, detail) {
  const dedupeKey = paymentId ? String(paymentId) : null;
  if (!dedupeKey || unmatchedCapturedAlerted.has(dedupeKey)) return;
  unmatchedCapturedAlerted.add(dedupeKey);
  const amountRupees = amountPaise != null ? Number(amountPaise) / 100 : 0;
  try {
    await sendTelegramIssueAlert(
      { orderId: 'UNMATCHED', totalAmount: amountRupees, customerInfo: {}, items: [] },
      'unmatched_payment',
      `${detail} (Payment ID: ${dedupeKey}, Amount: ₹${amountRupees})`
    );
  } catch (alertErr) {
    console.error('Failed to send unmatched payment Telegram alert:', alertErr.message);
  }
}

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
    return res.status(500).json({ error: 'Service unavailable' });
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

  const rawRazorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
  const rawRazorpayPaymentId = paymentEntity?.id;
  const rawFirebaseOrderId = paymentEntity?.notes?.firebase_order_id || orderEntity?.notes?.firebase_order_id;

  const razorpayOrderId = isValidId(rawRazorpayOrderId) ? rawRazorpayOrderId : null;
  const razorpayPaymentId = isValidId(rawRazorpayPaymentId) ? rawRazorpayPaymentId : null;
  let firebaseOrderId = isValidId(rawFirebaseOrderId) ? rawFirebaseOrderId : null;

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
          headers: { Authorization: authHeader },
          signal: AbortSignal.timeout(8000)
        });
        if (!rzpRes.ok) {
          const errText = await rzpRes.text().catch(() => '');
          console.error(`Razorpay API call failed for payment ${razorpayPaymentId} (status ${rzpRes.status}):`, errText);
          if (rzpRes.status >= 500 || rzpRes.status === 429 || rzpRes.status === 401) {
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
        if (paymentApiData.status === 'captured') {
          await alertUnmatchedCaptured(
            razorpayPaymentId,
            paymentApiData.amount,
            `Captured payment order_id mismatch (${paymentApiData.order_id} != ${razorpayOrderId})`
          );
        }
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
            await recordExtraPayment({
              firebaseOrderId,
              razorpayPaymentId,
              amountRupees: paymentApiData.amount / 100
            });
          } catch (extraErr) {
            console.error("Failed recording extra payment in webhook:", extraErr.message);
          }
          return res.status(200).json({ received: true });
        }

        if (!confErr.status || confErr.status >= 500) {
          return res.status(500).json({ error: 'Internal server error' });
        }

        if (
          confErr.status === 404 ||
          (confErr.status === 400 && /notes do not match|Payment order mismatch/i.test(confErr.message))
        ) {
          await alertUnmatchedCaptured(razorpayPaymentId, paymentApiData.amount, confErr.message);
        }

        return res.status(200).json({ received: true });
      }
    } else {
      console.warn(`Webhook ${event} received but missing identifiers: firebaseOrderId=${firebaseOrderId}, razorpayOrderId=${razorpayOrderId}, razorpayPaymentId=${razorpayPaymentId}`);
      if (event === 'order.paid' || paymentEntity?.status === 'captured') {
        await alertUnmatchedCaptured(
          razorpayPaymentId || razorpayOrderId || `missing_${event}`,
          paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount,
          `Missing order identifiers on ${event}`
        );
      }
    }
  } else if (event === 'payment.failed') {
    if (firebaseOrderId && adminDb) {
      try {
        const orderRef = adminDb.collection('orders').doc(firebaseOrderId);
        const failReason = paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed';
        const txResult = await adminDb.runTransaction(async (transaction) => {
          const orderDoc = await transaction.get(orderRef);
          if (!orderDoc.exists) return null;

          const orderData = { id: orderDoc.id, ...orderDoc.data() };
          const confirmedStatuses = ['Order Confirmed', 'Shipping', 'Ready to Deliver', 'Delivered Successfully'];
          if (orderData.transactionId || confirmedStatuses.includes(orderData.status)) {
            return { shouldAlert: false };
          }

          const existingAlerts = Array.isArray(orderData.alertsSent) ? orderData.alertsSent : [];
          const shouldAlert =
            !existingAlerts.includes('payment_failed') &&
            !existingAlerts.includes('checkout_closed');

          const updates = { failureReason: failReason };
          if (shouldAlert) {
            updates.alertsSent = FieldValue.arrayUnion('payment_failed');
          }
          transaction.update(orderRef, updates);

          return { shouldAlert, order: orderData };
        });

        if (txResult?.shouldAlert && txResult.order) {
          await sendTelegramIssueAlert(txResult.order, 'payment_failed', failReason);
        }
      } catch (failErr) {
        console.error("Error processing payment.failed webhook event:", failErr.message);
      }
    }
  }

  // Always return 200 once signature is valid
  return res.status(200).json({ received: true });
}
