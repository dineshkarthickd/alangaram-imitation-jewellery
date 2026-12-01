import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './_lib/firebaseAdmin.js';
import { requireAdmin } from './_lib/auth.js';
import { isValidId } from './_lib/validation.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  let adminUser;
  try {
    adminUser = await requireAdmin(req);
  } catch (err) {
    return res.status(err.status || 401).json({ error: err.message });
  }

  const { firebase_order_id, reason } = req.body || {};

  if (!isValidId(firebase_order_id)) {
    return res.status(400).json({ error: 'Invalid or missing firebase_order_id' });
  }

  try {
    const orderRef = adminDb.collection('orders').doc(firebase_order_id);

    const txResult = await adminDb.runTransaction(async (transaction) => {
      const orderDoc = await transaction.get(orderRef);
      if (!orderDoc.exists) {
        const err = new Error('Order not found');
        err.status = 404;
        throw err;
      }

      const orderData = orderDoc.data();

      if (orderData.status === 'Cancelled') {
        const err = new Error('Order is already cancelled');
        err.status = 400;
        throw err;
      }

      if (orderData.status === 'Delivered Successfully') {
        const err = new Error('Delivered orders cannot be cancelled');
        err.status = 400;
        throw err;
      }

      const isPaid = Boolean(orderData.transactionId);
      const hasStockIssue = orderData.stockIssue === true;
      const shouldRestoreStock = isPaid && !orderData.stockRestored && !hasStockIssue;
      const skippedProductIds = [];

      if (shouldRestoreStock) {
        const items = Array.isArray(orderData.items) ? orderData.items : [];
        const productQtys = new Map();
        for (const item of items) {
          const rawId = item.productId ?? item.id;
          if (rawId) {
            const docId = String(rawId);
            const qty = Number(item.quantity) || 1;
            productQtys.set(docId, (productQtys.get(docId) || 0) + qty);
          }
        }

        // Read all product documents first before any writes in the transaction
        const productSnaps = new Map();
        for (const docId of productQtys.keys()) {
          const prodRef = adminDb.collection('products').doc(docId);
          const prodSnap = await transaction.get(prodRef);
          productSnaps.set(docId, { ref: prodRef, snap: prodSnap });
        }

        for (const [docId, addQty] of productQtys.entries()) {
          const { ref: prodRef, snap: prodSnap } = productSnaps.get(docId);
          if (prodSnap.exists) {
            transaction.update(prodRef, {
              stock: FieldValue.increment(addQty)
            });
          } else {
            skippedProductIds.push(docId);
          }
        }
      }

      const adminEmail = adminUser.email || 'admin';
      let note = reason ? `Cancelled by admin: ${reason}` : 'Cancelled by admin';
      if (hasStockIssue) {
        note += ' (Oversold order: check stock manually)';
      } else if (skippedProductIds.length > 0) {
        note += ` (stock not restored for deleted product(s): ${skippedProductIds.join(', ')})`;
      }

      const updateData = {
        status: 'Cancelled',
        cancelledAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        statusHistory: FieldValue.arrayUnion({
          status: 'Cancelled',
          at: new Date().toISOString(),
          by: adminEmail,
          note
        })
      };

      if (hasStockIssue) {
        updateData.stockRestored = false;
      } else if (isPaid) {
        updateData.stockRestored = true;
      }

      transaction.update(orderRef, updateData);

      return {
        success: true,
        isPaid,
        hasStockIssue,
        skippedProductIds,
        transactionId: orderData.transactionId || null,
        orderId: orderData.orderId || firebase_order_id
      };
    });

    const refundNote = txResult.isPaid && txResult.transactionId
      ? `Razorpay refund must be done manually in the Razorpay dashboard for Payment ID: ${txResult.transactionId}`
      : null;

    const stockNote = txResult.hasStockIssue
      ? 'Oversold order: check stock manually'
      : null;

    return res.status(200).json({
      success: true,
      message: 'Order cancelled successfully',
      isPaid: txResult.isPaid,
      transactionId: txResult.transactionId,
      refundNote,
      stockNote,
      skippedProductIds: txResult.skippedProductIds
    });
  } catch (error) {
    console.error('admin-cancel-order error:', error);
    const status = error.status || 500;
    return res.status(status).json({
      error: status < 500 ? (error.message || 'Request failed') : 'Internal server error'
    });
  }
}
