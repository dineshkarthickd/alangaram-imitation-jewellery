import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './firebaseAdmin.js';
import { sendOrderEmail, sendTelegramOrderAlert, sendTelegramIssueAlert } from './notify.js';

export async function confirmOrder({ firebaseOrderId, razorpayOrderId, razorpayPaymentId, paidAmountPaise, source, expectedUserId }) {
  if (!adminDb) {
    console.error('confirmOrder: adminDb is not initialized');
    const err = new Error('Service temporarily unavailable');
    err.status = 500;
    throw err;
  }

  const key_id = process.env.RAZORPAY_KEY_ID;
  const key_secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key_id || !key_secret) {
    console.error('confirmOrder: Missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET');
    const err = new Error('Payment service unavailable');
    err.status = 500;
    throw err;
  }

  const rzpOrderRes = await fetch(`https://api.razorpay.com/v1/orders/${razorpayOrderId}`, {
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${key_id}:${key_secret}`).toString('base64')
    },
    signal: AbortSignal.timeout(8000)
  });

  if (!rzpOrderRes.ok) {
    const err = new Error(`Failed to fetch Razorpay order: ${rzpOrderRes.status}`);
    err.status = (rzpOrderRes.status >= 500 || rzpOrderRes.status === 429 || rzpOrderRes.status === 401) ? 500 : 400;
    throw err;
  }

  const rzpOrderData = await rzpOrderRes.json();
  if (rzpOrderData.notes?.firebase_order_id !== firebaseOrderId) {
    const err = new Error('Razorpay order notes do not match this order');
    err.status = 400;
    throw err;
  }

  const orderRef = adminDb.collection('orders').doc(firebaseOrderId);

  const txResult = await adminDb.runTransaction(async (transaction) => {
    const orderDoc = await transaction.get(orderRef);
    if (!orderDoc.exists) {
      const err = new Error('Order not found');
      err.status = 404;
      throw err;
    }

    const orderData = orderDoc.data();

    if (expectedUserId && orderData.userId !== expectedUserId) {
      const err = new Error('Forbidden: You do not own this order');
      err.status = 403;
      throw err;
    }

    if (!orderData.amountVerifiedAt) {
      const err = new Error('Order amount has not been verified by server');
      err.status = 400;
      throw err;
    }

    // Check that Razorpay order matches: either in razorpayOrderIds array or legacy razorpayOrderId
    const matchesRazorpayOrder = 
      (Array.isArray(orderData.razorpayOrderIds) && orderData.razorpayOrderIds.includes(razorpayOrderId)) ||
      orderData.razorpayOrderId === razorpayOrderId;

    if (!matchesRazorpayOrder) {
      const err = new Error('Payment order mismatch');
      err.status = 400;
      throw err;
    }

    // Idempotent branch: if already confirmed with this razorpayPaymentId
    if (orderData.transactionId === razorpayPaymentId) {
      return { success: true, alreadyProcessed: true, order: { ...orderData, id: orderDoc.id } };
    }

    // Confirmable statuses: ['Pending Payment', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout']
    const CONFIRMABLE_STATUSES = ['Pending Payment', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout'];
    if (!CONFIRMABLE_STATUSES.includes(orderData.status)) {
      const err = new Error(`Order status conflict: '${orderData.status}' is not confirmable`);
      err.status = 409;
      throw err;
    }

    // Verify paid amount (always falling back to Razorpay order amount_paid / amount)
    const effectivePaidPaise = paidAmountPaise != null
      ? paidAmountPaise
      : (rzpOrderData.amount_paid ?? rzpOrderData.amount);
    if (effectivePaidPaise != null) {
      const expectedPaise = Math.round(Number(orderData.totalAmount) * 100);
      const paidPaiseNum = Number(effectivePaidPaise);
      if (paidPaiseNum !== expectedPaise) {
        const alertsSent = Array.isArray(orderData.alertsSent) ? orderData.alertsSent : [];
        const existingMismatches = Array.isArray(orderData.paymentMismatches) ? orderData.paymentMismatches : [];
        const mismatchExists = existingMismatches.some(m => m?.paymentId === razorpayPaymentId);
        const mismatchAlertKey = `amount_mismatch:${razorpayPaymentId}`;
        const shouldAlert = !alertsSent.includes(mismatchAlertKey);
        if (!mismatchExists || shouldAlert) {
          const updateData = {};
          if (!mismatchExists) {
            updateData.paymentMismatches = FieldValue.arrayUnion({
              paymentId: razorpayPaymentId,
              paidPaise: paidPaiseNum,
              expectedPaise,
              at: new Date().toISOString()
            });
          }
          if (shouldAlert) {
            updateData.alertsSent = FieldValue.arrayUnion(mismatchAlertKey);
          }
          transaction.update(orderRef, updateData);
        }
        return {
          mismatch: true,
          shouldAlert,
          order: { ...orderData, id: orderDoc.id },
          paymentId: razorpayPaymentId,
          paidPaise: paidPaiseNum,
          expectedPaise
        };
      }
    }

    // Group product quantities per doc ID with strict quantity validation
    const items = Array.isArray(orderData.items) ? orderData.items : [];
    if (items.length === 0) {
      const err = new Error('Order contains no items');
      err.status = 400;
      throw err;
    }

    const productQtys = new Map();
    for (const item of items) {
      const rawDocId = item.productId ?? item.id;
      if (!rawDocId) {
        const err = new Error('Order item is missing product identifier');
        err.status = 400;
        throw err;
      }
      const qty = item.quantity;
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
        const err = new Error(`Invalid item quantity: ${qty}. Must be an integer between 1 and 20`);
        err.status = 400;
        throw err;
      }
      const docId = String(rawDocId);
      productQtys.set(docId, (productQtys.get(docId) || 0) + qty);
    }

    // Read all products in transaction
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
      transactionId: razorpayPaymentId,
      confirmedBy: source || 'client-verify',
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

  if (txResult.mismatch) {
    const { order, shouldAlert, paidPaise, expectedPaise } = txResult;

    if (shouldAlert) {
      const paidRupees = paidPaise / 100;
      const expectedRupees = expectedPaise / 100;
      await sendTelegramIssueAlert(
        order,
        'amount_mismatch',
        `Paid ₹${paidRupees}, expected ₹${expectedRupees}. Refund or adjust manually.`
      ).catch(alertErr => console.error("Failed to send mismatch alert:", alertErr));
    }

    const err = new Error('Paid amount does not match order amount');
    err.status = 400;
    throw err;
  }

  // Notify only when NOT alreadyProcessed
  if (!txResult.alreadyProcessed) {
    await Promise.allSettled([
      sendOrderEmail(txResult.order).catch(err => console.error("Email notification error:", err)),
      sendTelegramOrderAlert(txResult.order).catch(err => console.error("Telegram notification error:", err))
    ]);
  }

  return txResult;
}

/**
 * Atomically records an extra payment on an already-confirmed order and
 * sends at most one Telegram alert per paymentId.
 */
export async function recordExtraPayment({ firebaseOrderId, razorpayPaymentId, amountRupees }) {
  if (!adminDb || !firebaseOrderId || !razorpayPaymentId) return;

  const orderRef = adminDb.collection('orders').doc(firebaseOrderId);
  const alertKey = `extra_payment:${razorpayPaymentId}`;

  const txResult = await adminDb.runTransaction(async (transaction) => {
    const orderDoc = await transaction.get(orderRef);
    if (!orderDoc.exists) return null;

    const orderData = orderDoc.data();
    const existingExtra = Array.isArray(orderData.extraPayments) ? orderData.extraPayments : [];
    const alertsSent = Array.isArray(orderData.alertsSent) ? orderData.alertsSent : [];
    const alreadyRecorded = existingExtra.some(e => e?.paymentId === razorpayPaymentId);
    const shouldAlert = !alreadyRecorded && !alertsSent.includes(alertKey);

    if (alreadyRecorded && alertsSent.includes(alertKey)) {
      return { shouldAlert: false, order: null };
    }

    const updateData = {};
    if (!alreadyRecorded) {
      updateData.extraPayments = FieldValue.arrayUnion({
        paymentId: razorpayPaymentId,
        amount: amountRupees != null ? amountRupees : 0,
        at: new Date().toISOString()
      });
    }
    if (!alertsSent.includes(alertKey)) {
      updateData.alertsSent = FieldValue.arrayUnion(alertKey);
    }

    if (Object.keys(updateData).length > 0) {
      transaction.update(orderRef, updateData);
    }

    return { shouldAlert, order: { ...orderData, id: orderDoc.id } };
  });

  if (txResult?.shouldAlert && txResult.order) {
    const paidRupees = amountRupees != null ? amountRupees : (txResult.order.totalAmount || 0);
    const alertText = txResult.order.status === 'Cancelled'
      ? `Payment received for a CANCELLED order (${razorpayPaymentId}, ₹${paidRupees}). Refund in Razorpay.`
      : `Customer paid ₹${paidRupees} again (${razorpayPaymentId}). Refund in Razorpay.`;
    await sendTelegramIssueAlert(txResult.order, 'extra_payment', alertText);
  }
}
