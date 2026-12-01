import { requireAdmin } from './_lib/auth.js';
import { adminDb } from './_lib/firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    await requireAdmin(req);
  } catch (err) {
    return res.status(err.status || 401).json({ error: err.message });
  }

  try {
    const { customBotToken, customChatId } = req.body || {};

    let botToken = customBotToken?.trim() || process.env.TELEGRAM_BOT_TOKEN;
    let chatId = customChatId?.trim() || process.env.TELEGRAM_CHAT_ID;

    // Check dynamic Firestore settings if no direct override passed
    if (!customBotToken || !customChatId) {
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
    }

    if (!botToken || !chatId) {
      return res.status(400).json({
        error: 'Telegram credentials are not configured'
      });
    }

    // Admin Test Alert
    const testMessage = `🎉 <b>TELEGRAM NOTIFICATION CONNECTED!</b> ⚡\n\nYour <b>Alangaram Imitation Jewellery</b> store is successfully linked to this chat.\n\nYou will receive instant notifications here whenever a customer places an order!`;

    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: testMessage,
        parse_mode: 'HTML'
      })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.description || 'Telegram API Test Error');
    }

    return res.status(200).json({ success: true, message: 'Test message sent successfully!' });
  } catch (error) {
    console.error('Telegram Server Error:', error);
    const status = error.status && error.status < 500 ? error.status : 500;
    return res.status(status).json({
      error: status < 500 ? error.message : 'Failed to send telegram notification'
    });
  }
}
