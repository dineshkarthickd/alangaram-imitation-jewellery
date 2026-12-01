import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_lib/firebaseAdmin.js';
import { requireUser } from './_lib/auth.js';
import { shippingFor, parseAmount } from './_lib/pricing.js';
import { confirmOrder } from './_lib/confirmOrder.js';
import { isValidId } from './_lib/validation.js';

async function commitOrderPaymentSession(orderRef, allowedStatuses, fields) {
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) {
      const err = new Error('Order not found');
      err.status = 404;
      throw err;
    }
    const fresh = snap.data();
    if (fresh.transactionId || !allowedStatuses.includes(fresh.status)) {
      return { conflict: true, orderId: fresh.orderId };
    }
    tx.update(orderRef, {
      ...fields,
      status: 'Pending Payment',
      amountVerifiedAt: FieldValue.serverTimestamp()
    });
    return { conflict: false };
  });
}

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
    console.error('razorpay handler: adminDb is not initialized');
    return res.status(500).json({ error: 'Service temporarily unavailable' });
  }

  const { firebase_order_id } = req.body || {};
  if (!isValidId(firebase_order_id)) {
    return res.status(400).json({ error: 'Invalid or missing firebase_order_id' });
  }

  try {
    const orderRef = adminDb.collection('orders').doc(firebase_order_id);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = orderSnap.data();

    if (order.userId !== decoded.uid) {
      return res.status(403).json({ error: 'Forbidden: You do not own this order' });
    }

    const allowedStatuses = ['Pending Payment', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout'];
    if (!allowedStatuses.includes(order.status)) {
      return res.status(400).json({ error: `Order status is '${order.status}', cannot initiate payment` });
    }

    if (order.customerInfo?.state === 'Overseas (Outside India)') {
      return res.status(400).json({ error: 'Overseas orders must be placed via WhatsApp' });
    }

    const key_id = process.env.RAZORPAY_KEY_ID;
    const key_secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key_id || !key_secret) {
      console.error("Razorpay API keys are missing in Environment Variables");
      return res.status(500).json({ error: 'Payment service unavailable' });
    }

    // Check every ID in order.razorpayOrderIds (and order.razorpayOrderId) BEFORE item validation
    // so a customer who has already paid always receives alreadyPaid even if products changed since.
    const existingIds = new Set();
    if (order.razorpayOrderId) existingIds.add(order.razorpayOrderId);
    if (Array.isArray(order.razorpayOrderIds)) {
      order.razorpayOrderIds.forEach(id => existingIds.add(id));
    }

    const authHeader = 'Basic ' + Buffer.from(key_id + ':' + key_secret).toString('base64');
    const inspectedOrders = [];

    for (const rzpId of existingIds) {
      try {
        const checkRes = await fetch(`https://api.razorpay.com/v1/orders/${rzpId}`, {
          headers: { 'Authorization': authHeader },
          signal: AbortSignal.timeout(8000)
        });
        if (checkRes.ok) {
          const checkData = await checkRes.json();
          if (checkData.status === 'paid') {
            let capturedPayment = null;
            try {
              const paymentsRes = await fetch(`https://api.razorpay.com/v1/orders/${rzpId}/payments`, {
                headers: { 'Authorization': authHeader },
                signal: AbortSignal.timeout(8000)
              });
              if (paymentsRes.ok) {
                const paymentsData = await paymentsRes.json();
                const paymentList = Array.isArray(paymentsData.items) ? paymentsData.items : [];
                capturedPayment = paymentList.find(p => p.status === 'captured') || null;
              }
            } catch (payFetchErr) {
              console.warn('Failed to fetch payments for paid Razorpay order:', payFetchErr.message);
            }
            if (!capturedPayment) {
              return res.status(503).json({
                error: 'Payment status check failed, please retry in a minute'
              });
            }
            await confirmOrder({
              firebaseOrderId: firebase_order_id,
              razorpayOrderId: rzpId,
              razorpayPaymentId: capturedPayment.id,
              paidAmountPaise: capturedPayment.amount,
              source: 'reconcile'
            });
            return res.status(200).json({
              alreadyPaid: true,
              orderId: order.orderId
            });
          } else {
            inspectedOrders.push(checkData);
          }
        }
      } catch (checkErr) {
        console.warn('Failed to inspect existing Razorpay order:', checkErr.message);
      }
    }

    const items = Array.isArray(order.items) ? order.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Order contains no items' });
    }

    // 1. Validate quantities and group items by product doc ID
    const productQtys = new Map();
    for (const item of items) {
      const rawDocId = item.productId ?? item.id;
      if (!rawDocId) {
        return res.status(400).json({ error: 'Order item is missing product identifier' });
      }
      const qty = item.quantity;
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
        return res.status(400).json({ error: `Invalid item quantity: ${qty}. Must be an integer between 1 and 20` });
      }
      const docId = String(rawDocId);
      productQtys.set(docId, (productQtys.get(docId) || 0) + qty);
    }

    // 2. Load each product and verify stock
    const productDocs = new Map();
    for (const [docId, totalQty] of productQtys.entries()) {
      const prodSnap = await adminDb.collection('products').doc(docId).get();
      if (!prodSnap.exists) {
        return res.status(400).json({ error: `Product '${docId}' no longer exists` });
      }
      const prodData = prodSnap.data();
      if (prodData.archived === true) {
        return res.status(400).json({ error: `Product '${prodData.name || docId}' is no longer available` });
      }
      const stock = Number(prodData.stock) || 0;
      if (stock < totalQty) {
        return res.status(400).json({
          error: `Insufficient stock for '${prodData.name || docId}'. Available: ${stock}, Requested: ${totalQty}`
        });
      }
      productDocs.set(docId, prodData);
    }

    // 2b. Verify requested item sizes against each product's current sizes
    for (const item of items) {
      const docId = String(item.productId ?? item.id);
      const prodData = productDocs.get(docId);
      const availableSizes = Array.isArray(prodData.sizes) ? prodData.sizes : [];
      if (availableSizes.length > 0) {
        if (!item.size) {
          return res.status(400).json({
            error: `Size selection is required for ${prodData.name || docId}`
          });
        }
        if (!availableSizes.includes(item.size)) {
          return res.status(400).json({
            error: `Size ${item.size} is no longer available for ${prodData.name || docId}`
          });
        }
      }
    }

    // 3. Price each line: parseAmount(product.finalPrice) * qty
    let itemsSubtotal = 0;
    const repricedItems = items.map(item => {
      const docId = String(item.productId ?? item.id);
      const prodData = productDocs.get(docId);
      const lineQty = item.quantity;
      const unitPrice = parseAmount(prodData.finalPrice);
      itemsSubtotal += unitPrice * lineQty;
      const cleanFinalPrice = String(prodData.finalPrice ?? '').replace(/^₹\s*/, '');
      const availableSizes = Array.isArray(prodData.sizes) ? prodData.sizes : [];
      const validatedSize = availableSizes.length > 0 && typeof item.size === 'string' && availableSizes.includes(item.size)
        ? item.size
        : null;
      return {
        id: item.id ?? docId,
        productId: docId,
        name: String(prodData.name || 'Item'),
        image: String(prodData.images?.[0] || prodData.image || ''),
        price: `₹ ${cleanFinalPrice}`,
        quantity: lineQty,
        ...(validatedSize ? { size: validatedSize } : {})
      };
    });

    // 4. Add shipping (charge ₹60 other-South-India rate if Tamil Nadu state doesn't match 60-64 pincode)
    const rawState = order.customerInfo?.state;
    const cleanPin = String(order.customerInfo?.pincode || '').replace(/\D/g, '');
    const statePincodeMismatch = rawState === 'Tamil Nadu' && !/^6[0-4]/.test(cleanPin);
    const shippingCost = statePincodeMismatch ? 60 : shippingFor(rawState);
    const totalAmount = itemsSubtotal + shippingCost;
    const razorpayAmount = Math.round(totalAmount * 100); // paise

    const reusableOrder = inspectedOrders.find(d => d.amount === razorpayAmount) || null;

    if (reusableOrder) {
      const txRes = await commitOrderPaymentSession(orderRef, allowedStatuses, {
        razorpayOrderIds: FieldValue.arrayUnion(reusableOrder.id),
        totalAmount: totalAmount,
        shippingCost: shippingCost,
        shippingMismatch: statePincodeMismatch,
        items: repricedItems,
        ...(decoded.email ? { accountEmail: decoded.email } : {})
      });
      if (txRes.conflict) {
        return res.status(409).json({ alreadyPaid: true, orderId: txRes.orderId });
      }

      return res.status(200).json({
        id: reusableOrder.id,
        amount: reusableOrder.amount,
        currency: reusableOrder.currency,
        totalAmount: totalAmount
      });
    }

    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Basic ' + Buffer.from(key_id + ':' + key_secret).toString('base64')
      },
      body: JSON.stringify({
        amount: razorpayAmount,
        currency: 'INR',
        receipt: order.orderId,
        notes: {
          firebase_order_id: firebase_order_id
        }
      }),
      signal: AbortSignal.timeout(8000)
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error(`Razorpay order creation error (${response.status}):`, data);
      return res.status(502).json({ error: 'Payment could not be started' });
    }

    // Update the Firestore order inside a transaction so we never revert a confirmed order
    const txRes = await commitOrderPaymentSession(orderRef, allowedStatuses, {
      razorpayOrderId: data.id,
      razorpayOrderIds: FieldValue.arrayUnion(data.id),
      totalAmount: totalAmount,
      shippingCost: shippingCost,
      shippingMismatch: statePincodeMismatch,
      items: repricedItems,
      ...(decoded.email ? { accountEmail: decoded.email } : {})
    });
    if (txRes.conflict) {
      return res.status(409).json({ alreadyPaid: true, orderId: txRes.orderId });
    }

    return res.status(200).json({
      id: data.id,
      amount: data.amount,
      currency: data.currency,
      totalAmount: totalAmount
    });

  } catch (error) {
    console.error('Razorpay handler error:', error);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
