import nodemailer from 'nodemailer';
import { adminDb } from './firebaseAdmin.js';
import { escapeHtml, escapeTelegramHtml } from './escape.js';

export async function sendOrderEmail(order) {
  if (!order) return;
  const cInfo = order.customerInfo || {};
  const customerEmail = order.accountEmail || cInfo.email;
  if (!customerEmail) {
    console.warn('sendOrderEmail: Customer email missing on order', order.orderId);
    return;
  }

  const emailUser = process.env.EMAIL_USER;
  const emailPass = process.env.EMAIL_PASS;
  if (!emailUser || !emailPass) {
    console.warn('sendOrderEmail: EMAIL_USER or EMAIL_PASS not configured');
    return;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: emailUser,
      pass: emailPass
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000
  });

  const items = Array.isArray(order.items) ? order.items : [];
  const itemsHtml = items.map(item => {
    const safeName = escapeHtml(item.name || 'Item');
    const safeSize = item.size ? ` (Size: ${escapeHtml(item.size)})` : '';
    const safeQty = Number(item.quantity) || 1;
    const safePrice = item.price ? escapeHtml(String(item.price)) : '';
    return `<li style="margin-bottom: 10px; border-bottom: 1px solid #eee; padding-bottom: 10px;">
      <p style="margin: 0; font-weight: bold;">${safeName}${safeSize}</p>
      <p style="margin: 0; color: #666;">Quantity: ${safeQty}</p>
      <p style="margin: 0; color: #666;">Price: ${safePrice.startsWith('₹') ? safePrice : `₹${safePrice}`}</p>
    </li>`;
  }).join('');

  const safeCustomerName = escapeHtml(cInfo.name || 'Valued Customer');
  const safeOrderId = escapeHtml(order.orderId || '');
  const safeShippingAddress = `${escapeHtml(cInfo.address || '')}, ${escapeHtml(cInfo.district || '')}, ${escapeHtml(cInfo.state || '')} - ${escapeHtml(cInfo.pincode || '')}`;

  const isTamilNadu = cInfo.state === 'Tamil Nadu';
  const estimatedDeliveryText = isTamilNadu ? '7–10 days' : 'depends on courier (usually 7–14 days)';

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #ddd; border-radius: 8px;">
      <div style="text-align: center; margin-bottom: 20px;">
        <h1 style="color: #C4A47C; margin: 0;">Alangaram Imitation Jewellery</h1>
        <p style="color: #666; margin-top: 5px;">Order Confirmation</p>
      </div>
      
      <p>Dear ${safeCustomerName},</p>
      <p>Thank you for your purchase! We have successfully received your order.</p>
      
      <div style="background-color: #f9f9f9; padding: 15px; border-radius: 5px; margin: 20px 0;">
        <h3 style="margin-top: 0; color: #333;">Order Details</h3>
        <p style="margin: 5px 0;"><strong>Order ID:</strong> ${safeOrderId}</p>
        <p style="margin: 5px 0;"><strong>Total Amount:</strong> ₹${order.totalAmount}</p>
        <p style="margin: 5px 0;"><strong>Estimated Delivery:</strong> ${escapeHtml(estimatedDeliveryText)}</p>
        <p style="margin: 5px 0;"><strong>Shipping Address:</strong><br>${safeShippingAddress}</p>
      </div>
      
      <h3 style="color: #333;">Items Ordered</h3>
      <ul style="list-style-type: none; padding: 0;">
        ${itemsHtml}
      </ul>
      
      <p style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; color: #666; font-size: 12px; text-align: center;">
        If you have any questions about your order, please contact us at alangaramimitationjewellery@gmail.com
      </p>
    </div>
  `;

  const mailOptions = {
    from: `"Alangaram Jewellery" <${emailUser}>`,
    to: customerEmail,
    subject: `Order Confirmation - ${order.orderId}`,
    html: htmlContent
  };

  const info = await transporter.sendMail(mailOptions);
  console.log('Email sent:', info.response || info.messageId);
  return info;
}

const truncateText = (val, max = 100) => {
  const s = String(val ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

const buildBoundedTelegramMessage = (prefix, itemLines, suffix, maxLen = 4000) => {
  const full = `${prefix}${itemLines.join('\n\n')}${suffix}`;
  if (full.length <= maxLen) return full;

  const lines = [...itemLines];
  let omitted = 0;
  while (lines.length > 0) {
    lines.pop();
    omitted += 1;
    const moreText = `\n\n…and ${omitted} more`;
    const candidate = `${prefix}${lines.join('\n\n')}${moreText}${suffix}`;
    if (candidate.length <= maxLen) {
      return candidate;
    }
  }
  const fallback = `${prefix}…and ${omitted} more${suffix}`;
  return fallback.length > maxLen ? fallback.slice(0, maxLen) : fallback;
};

export async function sendTelegramOrderAlert(order) {
  if (!order) return;

  let botToken = process.env.TELEGRAM_BOT_TOKEN;
  let chatId = process.env.TELEGRAM_CHAT_ID;

  if (adminDb) {
    try {
      const telegramSnap = await adminDb.collection('settings').doc('telegram').get();
      if (telegramSnap.exists) {
        const data = telegramSnap.data();
        if (data?.botToken && data.botToken.trim()) botToken = data.botToken.trim();
        if (data?.chatId && data.chatId.trim()) chatId = data.chatId.trim();
      }
    } catch (dbErr) {
      console.warn("Could not read dynamic telegram settings, using env fallback:", dbErr.message);
    }
  }

  if (!botToken || !chatId) {
    console.warn("sendTelegramOrderAlert: Missing Telegram credentials");
    return;
  }

  const items = Array.isArray(order.items) ? order.items : [];
  const enrichedItems = await Promise.all(items.map(async (item) => {
    const rawId = item.productId ?? item.id;
    const docId = String(rawId);
    let sku = docId;
    if (adminDb) {
      try {
        const pSnap = await adminDb.collection('products').doc(docId).get();
        if (pSnap.exists && pSnap.data()?.productId) {
          sku = pSnap.data().productId;
        }
      } catch {
        // Fall back to docId
      }
    }
    return { ...item, sku };
  }));

  const itemLines = enrichedItems.map(item => {
    const safeSku = escapeTelegramHtml(item.sku || 'N/A');
    const safeName = escapeTelegramHtml(truncateText(item.name || 'Item', 100));
    const safeSize = item.size ? ` (Size: ${escapeTelegramHtml(item.size)})` : '';
    const safeQty = Number(item.quantity) || 1;
    return `Product ID: ${safeSku}\n• ${safeName}${safeSize} (x${safeQty})`;
  });

  const cInfo = order.customerInfo || {};
  const shippingCost = Number(order.shippingCost) || 0;
  const totalAmount = Number(order.totalAmount) || 0;
  const productPrice = Math.max(0, totalAmount - shippingCost);

  const stockIssueLine = order.stockIssue ? '\n⚠️ <b>STOCK ISSUE: oversold, check stock</b>\n' : '';
  const isStatePincodeMismatch =
    order.shippingMismatch === true ||
    (cInfo.state === 'Tamil Nadu' && !/^6[0-4]/.test(String(cInfo.pincode || '').replace(/\D/g, '')));
  const mismatchLine = isStatePincodeMismatch ? '\n⚠️ <b>State/pincode mismatch</b>\n' : '';

  const prefix = `🚨 <b>NEW ORDER RECEIVED!</b> 🚨${stockIssueLine}${mismatchLine}
    
<b>Order ID:</b> ${escapeTelegramHtml(order.orderId || 'N/A')}
<b>Customer:</b> ${escapeTelegramHtml(cInfo.name || 'N/A')}
<b>Mobile Number:</b> ${escapeTelegramHtml(cInfo.phone || 'N/A')}
<b>Email:</b> ${escapeTelegramHtml(order.accountEmail || cInfo.email || 'N/A')}
<b>Address:</b> ${escapeTelegramHtml(cInfo.address || 'N/A')}
<b>District:</b> ${escapeTelegramHtml(cInfo.district || 'N/A')}
<b>State:</b> ${escapeTelegramHtml(cInfo.state || 'N/A')}
<b>Pincode:</b> ${escapeTelegramHtml(cInfo.pincode || 'N/A')}
<b>Product Price:</b> ₹${productPrice}
<b>Shipping Charges:</b> ₹${shippingCost}
<b>Total Amount:</b> ₹${totalAmount}

<b>Items:</b>
`;
  const suffix = `\n\n⚡ <i>Check the Admin Dashboard for full details!</i>`;
  const message = buildBoundedTelegramMessage(prefix, itemLines, suffix, 4000);

  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: message,
      parse_mode: 'HTML'
    }),
    signal: AbortSignal.timeout(8000)
  });

  const data = await response.json();
  if (!response.ok) {
    console.error("Telegram API Error:", data);
    throw new Error(data.description || 'Telegram API Error');
  }

  return data;
}

export async function sendTelegramIssueAlert(order, reason, detail) {
  if (!order) return;

  let botToken = process.env.TELEGRAM_BOT_TOKEN;
  let chatId = process.env.TELEGRAM_CHAT_ID;

  if (adminDb) {
    try {
      const telegramSnap = await adminDb.collection('settings').doc('telegram').get();
      if (telegramSnap.exists) {
        const data = telegramSnap.data();
        if (data?.botToken && data.botToken.trim()) botToken = data.botToken.trim();
        if (data?.chatId && data.chatId.trim()) chatId = data.chatId.trim();
      }
    } catch (dbErr) {
      console.warn("Could not read dynamic telegram settings for issue alert:", dbErr.message);
    }
  }

  if (!botToken || !chatId) {
    console.warn("sendTelegramIssueAlert: Missing Telegram credentials");
    return;
  }

  const items = Array.isArray(order.items) ? order.items : [];
  const itemLines = items.map(item => {
    const safeName = escapeTelegramHtml(truncateText(item.name || 'Item', 100));
    const safeSize = item.size ? ` (Size: ${escapeTelegramHtml(String(item.size))})` : '';
    const safeQty = escapeTelegramHtml(String(item.quantity || 1));
    return `• ${safeName}${safeSize} (x${safeQty})`;
  });

  const cInfo = order.customerInfo || {};
  const rawPhone = cInfo.phone ? String(cInfo.phone).trim() : '';
  const cleanTel = rawPhone.replace(/[^\d+]/g, '');
  const phoneMarkup = cleanTel ? `<a href="tel:${cleanTel}">${escapeTelegramHtml(rawPhone)}</a>` : 'N/A';
  const totalAmount = Number(order.totalAmount) || 0;

  const paidReasons = new Set(['amount_mismatch', 'extra_payment', 'verification_failed', 'unmatched_payment']);
  const issueHeader = paidReasons.has(reason)
    ? '💰 <b>PAID – ACTION NEEDED</b>'
    : '⚠️ <b>PAYMENT NOT COMPLETED</b>';

  const issuePrefix = `${issueHeader}

<b>Order ID:</b> ${escapeTelegramHtml(String(order.orderId || order.id || 'N/A'))}
<b>Reason:</b> ${escapeTelegramHtml(String(reason || 'N/A'))}
<b>Detail:</b> ${escapeTelegramHtml(truncateText(detail || 'N/A', 100))}
<b>Customer:</b> ${escapeTelegramHtml(String(cInfo.name || 'N/A'))}
<b>Phone:</b> ${phoneMarkup}
<b>Email:</b> ${escapeTelegramHtml(String(order.accountEmail || cInfo.email || 'N/A'))}
<b>Amount:</b> ₹${totalAmount}

<b>Items:</b>
`;
  const message = itemLines.length > 0
    ? buildBoundedTelegramMessage(issuePrefix, itemLines, '', 4000)
    : `${issuePrefix}None`;

  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML'
      }),
      signal: AbortSignal.timeout(8000)
    });

    const data = await response.json();
    if (!response.ok) {
      console.error("Telegram Issue Alert Error:", data);
    }
    return data;
  } catch (err) {
    console.error("Failed to send Telegram issue alert:", err);
  }
}
