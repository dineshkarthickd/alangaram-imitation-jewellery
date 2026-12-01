import React, { useState, useEffect, useCallback } from 'react';
import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../config/firebase';
import { useAuth } from '../../context/AuthContext';
import { Loader2, CheckCircle2, Send, Bot, AlertCircle, Plus, Trash2, RotateCcw } from 'lucide-react';

const AdminStoreSettings = () => {
  const { currentUser } = useAuth();
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>({});

  // Document failure tracking
  const [loadFailed, setLoadFailed] = useState({ banner: false, admins: false, telegram: false });

  // Original snapshots for dirty diff
  const [originalBanner, setOriginalBanner] = useState<{ text: string; design: 1 | 2 | 3 | 4 } | null>(null);
  const [originalAdmins, setOriginalAdmins] = useState<string[] | null>(null);
  const [originalTelegram, setOriginalTelegram] = useState<{ botToken: string; chatId: string } | null>(null);

  // Form states
  const [bannerText, setBannerText] = useState('');
  const [bannerDesign, setBannerDesign] = useState<1 | 2 | 3 | 4>(1);
  const [adminEmails, setAdminEmails] = useState<string[]>(['']);

  // Dynamic Telegram Notification Keys
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);
  const [testTelegramResult, setTestTelegramResult] = useState<{ success: boolean; message: string } | null>(null);

  const fetchSettings = useCallback(async () => {
    setIsInitialLoading(true);
    setGlobalError(null);
    let bannerErr = false;
    let adminsErr = false;
    let telegramErr = false;

    // 1. Fetch Banner
    try {
      const bannerSnap = await getDoc(doc(db, 'settings', 'banner'));
      if (bannerSnap.exists()) {
        const bData = bannerSnap.data();
        const text = bData.text && bData.text !== 'Loading...' ? bData.text : '';
        const design = (bData.design as 1 | 2 | 3 | 4) || 1;
        setBannerText(text);
        setBannerDesign(design);
        setOriginalBanner({ text, design });
      } else {
        setOriginalBanner({ text: '', design: 1 });
      }
    } catch (err) {
      console.error('Error fetching banner settings:', err);
      bannerErr = true;
    }

    // 2. Fetch Admins
    try {
      const adminSnap = await getDoc(doc(db, 'settings', 'admins'));
      if (adminSnap.exists() && Array.isArray(adminSnap.data().emails)) {
        const emails: string[] = adminSnap.data().emails.map((e: any) => String(e).trim().toLowerCase()).filter(Boolean);
        setAdminEmails(emails.length > 0 ? emails : [currentUser?.email?.toLowerCase() || '']);
        setOriginalAdmins(emails);
      } else if (currentUser?.email) {
        const defaultList = [currentUser.email.toLowerCase()];
        setAdminEmails(defaultList);
        setOriginalAdmins(defaultList);
      } else {
        setOriginalAdmins([]);
      }
    } catch (err) {
      console.error('Error fetching admin settings:', err);
      adminsErr = true;
    }

    // 3. Fetch Telegram
    try {
      const telegramSnap = await getDoc(doc(db, 'settings', 'telegram'));
      if (telegramSnap.exists()) {
        const tData = telegramSnap.data();
        const botToken = tData.botToken || '';
        const chatId = tData.chatId || '';
        setTelegramBotToken(botToken);
        setTelegramChatId(chatId);
        setOriginalTelegram({ botToken, chatId });
      } else {
        setOriginalTelegram({ botToken: '', chatId: '' });
      }
    } catch (err) {
      console.error('Error fetching telegram settings:', err);
      telegramErr = true;
    }

    setLoadFailed({ banner: bannerErr, admins: adminsErr, telegram: telegramErr });
    if (bannerErr || adminsErr || telegramErr) {
      setGlobalError("Failed to load some store settings from the database. Save is disabled to protect saved data. Please click Retry.");
    }
    setIsInitialLoading(false);
  }, [currentUser]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const handleSendTestTelegram = async () => {
    if (!telegramBotToken.trim() || !telegramChatId.trim()) {
      setTestTelegramResult({ success: false, message: 'Please enter both Bot Token and Chat ID to test.' });
      return;
    }

    setIsTestingTelegram(true);
    setTestTelegramResult(null);

    try {
      const token = currentUser ? await currentUser.getIdToken() : '';
      const res = await fetch('/api/send-telegram', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          testAlert: true,
          customBotToken: telegramBotToken.trim(),
          customChatId: telegramChatId.trim()
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setTestTelegramResult({ success: true, message: 'Test sent. Click Save to keep these settings' });
      } else {
        setTestTelegramResult({ success: false, message: data.error || 'Failed to send test alert. Check token and chat ID.' });
      }
    } catch (err: any) {
      setTestTelegramResult({ success: false, message: err.message || 'Network error sending test alert.' });
    } finally {
      setIsTestingTelegram(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isInitialLoading) return;
    
    // Block save if any document failed to load
    if (loadFailed.banner || loadFailed.admins || loadFailed.telegram) {
      setGlobalError("Cannot save: One or more settings documents failed to load. Please click Retry to reload first.");
      scrollToTop();
      return;
    }

    setSettingsLoading(true);
    setSettingsSuccess(false);
    setGlobalError(null);

    const errors: Record<string, string> = {};
    if (!bannerText.trim() || bannerText.trim() === 'Loading...') errors.bannerText = "Valid Banner Text is required";

    // Clean and validate emails
    const cleanedEmails = adminEmails.map(e => e.trim().toLowerCase()).filter(Boolean);
    const uniqueEmails = Array.from(new Set(cleanedEmails));

    if (uniqueEmails.length === 0) {
      errors.adminEmails = "At least one valid Admin Email is required";
    }

    if (Object.keys(errors).length > 0) {
      setSettingsErrors(errors);
      setSettingsLoading(false);
      return;
    }
    
    setSettingsErrors({});

    // Enforce self-removal block
    const currentAdminEmail = currentUser?.email ? currentUser.email.trim().toLowerCase() : '';
    if (currentAdminEmail && !uniqueEmails.includes(currentAdminEmail)) {
      setGlobalError(`You cannot remove your own email (${currentUser?.email}) from the admin list.`);
      setSettingsLoading(false);
      scrollToTop();
      return;
    }

    try {
      const batch = writeBatch(db);
      let anyChanges = false;

      // 1. Banner changed?
      const bannerChanged = !originalBanner || 
        originalBanner.text !== bannerText.trim() || 
        originalBanner.design !== bannerDesign;

      if (bannerChanged && !loadFailed.banner) {
        batch.set(doc(db, "settings", "banner"), { 
          text: bannerText.trim(), 
          design: bannerDesign, 
          updatedAt: new Date() 
        });
        anyChanges = true;
      }

      // 2. Admins changed?
      const adminsChanged = !originalAdmins ||
        originalAdmins.length !== uniqueEmails.length ||
        originalAdmins.some((e, i) => e !== uniqueEmails[i]);

      if (adminsChanged && !loadFailed.admins) {
        batch.set(doc(db, "settings", "admins"), { 
          emails: uniqueEmails, 
          updatedAt: new Date() 
        });
        anyChanges = true;
      }

      // 3. Telegram changed?
      const telegramChanged = !originalTelegram ||
        originalTelegram.botToken !== telegramBotToken.trim() ||
        originalTelegram.chatId !== telegramChatId.trim();

      if (telegramChanged && !loadFailed.telegram) {
        batch.set(doc(db, "settings", "telegram"), {
          botToken: telegramBotToken.trim(),
          chatId: telegramChatId.trim(),
          updatedAt: new Date()
        });
        anyChanges = true;
      }

      if (anyChanges) {
        await batch.commit();
        setOriginalBanner({ text: bannerText.trim(), design: bannerDesign });
        setOriginalAdmins(uniqueEmails);
        setOriginalTelegram({ botToken: telegramBotToken.trim(), chatId: telegramChatId.trim() });
      }
      
      setSettingsSuccess(true);
      scrollToTop();
    } catch (error) {
      console.error('Error saving settings:', error);
      setGlobalError("Failed to save store settings to database.");
      scrollToTop();
    } finally {
      setSettingsLoading(false);
    }
  };

  const hasAnyLoadFailure = loadFailed.banner || loadFailed.admins || loadFailed.telegram;

  return (
    <div className="animate-fade-in space-y-6 md:space-y-8 bg-white/50 p-4 md:p-8 rounded-xl md:rounded-2xl border border-charcoal/5 shadow-sm">
      <div>
        <h2 className="text-lg md:text-2xl font-serif text-charcoal mb-1 md:mb-2">Store Settings</h2>
        <p className="text-charcoal/60 text-[10px] md:text-sm mb-4 md:mb-6">Manage global store configurations and admin access.</p>
      </div>

      {hasAnyLoadFailure && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-red-700">
          <div className="flex items-center gap-2">
            <AlertCircle size={20} className="flex-shrink-0" />
            <p className="text-xs md:text-sm font-medium">
              Failed to load some settings documents from the database. Save is disabled to protect saved data.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchSettings}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded text-xs font-semibold self-start sm:self-auto transition-colors"
          >
            <RotateCcw size={14} /> Retry
          </button>
        </div>
      )}

      {globalError && !hasAnyLoadFailure && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg flex items-center gap-3 text-red-700">
          <AlertCircle size={20} className="flex-shrink-0" />
          <p className="text-xs md:text-sm">{globalError}</p>
        </div>
      )}

      {settingsSuccess && !globalError && (
        <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg flex items-center gap-3 text-green-700">
          <CheckCircle2 size={20} className="flex-shrink-0" />
          <p className="text-xs md:text-sm font-medium">Store settings successfully updated!</p>
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-12 min-w-0">
        {/* Admin Access Section */}
        <div className="min-w-0">
          <h3 className="text-lg font-serif text-charcoal mb-4 border-b border-charcoal/10 pb-2">Admin Dashboard Access</h3>
          <p className="text-[10px] md:text-sm text-charcoal/60 mb-6">Manage accounts authorized to access the admin dashboard.</p>
          
          <div className="space-y-3 max-w-lg min-w-0">
            {adminEmails.map((email, idx) => (
              <div key={idx} className="flex gap-2 items-center min-w-0">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    const next = [...adminEmails];
                    next[idx] = e.target.value;
                    setAdminEmails(next);
                    if (settingsErrors.adminEmails) setSettingsErrors({ ...settingsErrors, adminEmails: '' });
                  }}
                  className="flex-1 bg-transparent border-b py-2 md:py-2.5 outline-none transition-colors text-[10px] md:text-sm border-charcoal/20 focus:border-[#C4A47C]"
                  placeholder="admin@example.com"
                />
                {adminEmails.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdminEmails(adminEmails.filter((_, i) => i !== idx));
                    }}
                    className="text-red-500 hover:text-red-700 p-1.5 transition-colors flex-shrink-0"
                    title="Remove admin"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            ))}
            
            {settingsErrors.adminEmails && (
              <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">
                {settingsErrors.adminEmails}
              </p>
            )}

            <button
              type="button"
              onClick={() => setAdminEmails([...adminEmails, ''])}
              className="text-xs font-medium text-[#C4A47C] hover:text-[#9e8360] flex items-center gap-1 pt-2 transition-colors"
            >
              <Plus size={14} /> Add Another Admin Email
            </button>
          </div>
        </div>

        {/* Telegram Notifications Section */}
        <div className="min-w-0">
          <h3 className="text-lg font-serif text-charcoal mb-4 border-b border-charcoal/10 pb-2 flex items-center gap-2">
            <Bot size={20} className="text-[#C4A47C]" /> Telegram Order Alerts
          </h3>
          <p className="text-[10px] md:text-sm text-charcoal/60 mb-6">
            Receive real-time alerts on your Telegram when an order is placed or fails verification.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 min-w-0 mb-4">
            <div className="min-w-0">
              <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Bot Token</label>
              <input 
                type="text" 
                value={telegramBotToken} 
                onChange={(e) => setTelegramBotToken(e.target.value)}
                className="w-full bg-transparent border-b border-charcoal/20 py-2 md:py-3 outline-none focus:border-[#C4A47C] transition-colors text-[10px] md:text-sm font-mono"
                placeholder="123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Chat ID</label>
              <input 
                type="text" 
                value={telegramChatId} 
                onChange={(e) => setTelegramChatId(e.target.value)}
                className="w-full bg-transparent border-b border-charcoal/20 py-2 md:py-3 outline-none focus:border-[#C4A47C] transition-colors text-[10px] md:text-sm font-mono"
                placeholder="-1001234567890 or 987654321"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 mt-4">
            <button
              type="button"
              disabled={isTestingTelegram || !telegramBotToken.trim() || !telegramChatId.trim()}
              onClick={handleSendTestTelegram}
              className="px-4 py-2 bg-charcoal text-white hover:bg-charcoal/80 disabled:opacity-40 rounded text-xs font-medium flex items-center gap-2 transition-colors shadow-sm"
            >
              {isTestingTelegram ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Send Test Message
            </button>
            {testTelegramResult && (
              <span className={`text-xs font-medium ${testTelegramResult.success ? 'text-green-600' : 'text-red-600'}`}>
                {testTelegramResult.message}
              </span>
            )}
          </div>
        </div>

        {/* Banner Section */}
        <div className="min-w-0">
          <h3 className="text-lg font-serif text-charcoal mb-4 border-b border-charcoal/10 pb-2">Announcement Banner</h3>
          <p className="text-[10px] md:text-sm text-charcoal/60 mb-6">Customize the banner shown at the top of the storefront.</p>

          <div className="space-y-6 max-w-lg min-w-0">
            <div>
              <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Banner Text</label>
              <input 
                type="text" 
                value={bannerText} 
                onChange={(e) => { setBannerText(e.target.value); if (settingsErrors.bannerText) setSettingsErrors({...settingsErrors, bannerText: ''}); }}
                className={`w-full bg-transparent border-b py-2 md:py-3 outline-none transition-colors text-[10px] md:text-sm ${settingsErrors.bannerText ? 'border-red-500' : 'border-charcoal/20 focus:border-[#C4A47C]'}`}
                placeholder="Free Shipping on all orders above ₹999"
              />
              {settingsErrors.bannerText && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{settingsErrors.bannerText}</p>}
            </div>

            <div>
              <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Banner Style</label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { id: 1, label: 'Gold Shimmer', desc: 'Warm gold theme' },
                  { id: 2, label: 'Charcoal Minimal', desc: 'Dark understated' },
                  { id: 3, label: 'Cream Elegance', desc: 'Soft luxury cream' },
                  { id: 4, label: 'Ruby Festive', desc: 'Rich maroon tint' }
                ].map(style => (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => setBannerDesign(style.id as 1 | 2 | 3 | 4)}
                    className={`p-3 rounded-lg border text-left transition-all ${
                      bannerDesign === style.id
                        ? 'border-[#C4A47C] bg-cream/40 shadow-sm'
                        : 'border-charcoal/10 hover:border-charcoal/30'
                    }`}
                  >
                    <p className="text-xs font-semibold text-charcoal">{style.label}</p>
                    <p className="text-[10px] text-charcoal/50 mt-0.5">{style.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Submit */}
        <div className="pt-4 border-t border-charcoal/10 flex items-center justify-between">
          <button 
            type="submit" 
            disabled={settingsLoading || isInitialLoading || hasAnyLoadFailure}
            className="btn-luxury btn-luxury-solid px-8 py-3 text-xs md:text-sm flex items-center gap-2 disabled:opacity-50"
          >
            {settingsLoading && <Loader2 size={16} className="animate-spin" />}
            Save Settings
          </button>
          {hasAnyLoadFailure && (
            <p className="text-red-500 text-xs font-medium">Save disabled due to load error</p>
          )}
        </div>
      </form>
    </div>
  );
};

export default AdminStoreSettings;
