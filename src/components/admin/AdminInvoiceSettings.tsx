import React, { useState, useEffect } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../../config/firebase';
import { Loader2, CheckCircle2, AlertCircle, RotateCcw } from 'lucide-react';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const AdminInvoiceSettings = () => {
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  // Original snapshot for dirty diff
  const [originalInvoice, setOriginalInvoice] = useState<{
    businessName: string;
    address: string;
    gstNumber: string;
    panNumber: string;
    signatoryName: string;
  } | null>(null);

  // Invoice Settings
  const [invBusinessName, setInvBusinessName] = useState('Alangaram Imitation Jewellery');
  const [invAddress, setInvAddress] = useState('');
  const [invGst, setInvGst] = useState('');
  const [invPan, setInvPan] = useState('');
  const [invSignatory, setInvSignatory] = useState('Authorized Signatory');

  const fetchSettings = async () => {
    setIsInitialLoading(true);
    setGlobalError(null);
    setLoadFailed(false);
    try {
      const invoiceSnap = await getDoc(doc(db, 'settings', 'invoice'));
      if (invoiceSnap.exists()) {
        const data = invoiceSnap.data();
        const bName = data.businessName || 'Alangaram Imitation Jewellery';
        const addr = data.address || '';
        const gst = data.gstNumber || '';
        const pan = data.panNumber || '';
        const signatory = data.signatoryName || 'Authorized Signatory';

        setInvBusinessName(bName);
        setInvAddress(addr);
        setInvGst(gst);
        setInvPan(pan);
        setInvSignatory(signatory);

        setOriginalInvoice({
          businessName: bName,
          address: addr,
          gstNumber: gst,
          panNumber: pan,
          signatoryName: signatory
        });
      } else {
        setOriginalInvoice({
          businessName: 'Alangaram Imitation Jewellery',
          address: '',
          gstNumber: '',
          panNumber: '',
          signatoryName: 'Authorized Signatory'
        });
      }
    } catch (error) {
      console.error('Error fetching invoice settings:', error);
      setLoadFailed(true);
      setGlobalError("Failed to load invoice settings from the database. Save is disabled to protect saved data. Please click Retry.");
    } finally {
      setIsInitialLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isInitialLoading) return;

    if (loadFailed) {
      setGlobalError("Cannot save: Invoice settings failed to load. Please click Retry to reload first.");
      scrollToTop();
      return;
    }

    setSettingsLoading(true);
    setSettingsSuccess(false);
    setGlobalError(null);

    const trimmedBusiness = invBusinessName.trim();
    const trimmedAddress = invAddress.trim();
    const trimmedGst = invGst.trim().toUpperCase();
    const trimmedPan = invPan.trim().toUpperCase();
    const trimmedSignatory = invSignatory.trim();

    if (!trimmedBusiness) {
      setGlobalError("Business Name is required");
      setSettingsLoading(false);
      scrollToTop();
      return;
    }

    // Validate GSTIN if filled
    if (trimmedGst && !GSTIN_REGEX.test(trimmedGst)) {
      setGlobalError("Invalid GSTIN format. Example: 22AAAAA0000A1Z5");
      setSettingsLoading(false);
      scrollToTop();
      return;
    }

    // Validate PAN if filled
    if (trimmedPan && !PAN_REGEX.test(trimmedPan)) {
      setGlobalError("Invalid PAN format. Example: ABCDE1234F");
      setSettingsLoading(false);
      scrollToTop();
      return;
    }

    // Dirty diff: check if any value changed
    const hasChanges = !originalInvoice ||
      originalInvoice.businessName !== trimmedBusiness ||
      originalInvoice.address !== trimmedAddress ||
      originalInvoice.gstNumber !== trimmedGst ||
      originalInvoice.panNumber !== trimmedPan ||
      originalInvoice.signatoryName !== trimmedSignatory;

    try {
      if (hasChanges) {
        await setDoc(doc(db, "settings", "invoice"), {
          businessName: trimmedBusiness,
          address: trimmedAddress,
          gstNumber: trimmedGst,
          panNumber: trimmedPan,
          signatoryName: trimmedSignatory,
          updatedAt: new Date()
        });

        setOriginalInvoice({
          businessName: trimmedBusiness,
          address: trimmedAddress,
          gstNumber: trimmedGst,
          panNumber: trimmedPan,
          signatoryName: trimmedSignatory
        });
      }
      
      setSettingsSuccess(true);
      scrollToTop();
    } catch (error) {
      console.error(error);
      setGlobalError("Failed to save invoice settings to database.");
      scrollToTop();
    } finally {
      setSettingsLoading(false);
    }
  };

  return (
    <div className="animate-fade-in space-y-6 md:space-y-8 bg-white/50 p-4 md:p-8 rounded-xl md:rounded-2xl border border-charcoal/5 shadow-sm">
      <div>
        <h2 className="text-lg md:text-2xl font-serif text-charcoal mb-1 md:mb-2">Invoice Settings</h2>
        <p className="text-charcoal/60 text-[10px] md:text-sm mb-4 md:mb-6">Configure the business details printed on customer PDF invoices.</p>
      </div>

      {loadFailed && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-red-700">
          <div className="flex items-center gap-2">
            <AlertCircle size={20} className="flex-shrink-0" />
            <p className="text-xs md:text-sm font-medium">
              Failed to load invoice settings from the database. Save is disabled to protect saved data.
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

      {globalError && !loadFailed && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg flex items-center gap-3 text-red-700">
          <AlertCircle size={20} className="flex-shrink-0" />
          <p className="text-xs md:text-sm">{globalError}</p>
        </div>
      )}

      {settingsSuccess && !globalError && (
        <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg flex items-center gap-3 text-green-700">
          <CheckCircle2 size={20} className="flex-shrink-0" />
          <p className="text-xs md:text-sm font-medium">Invoice settings successfully updated!</p>
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-8 min-w-0">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 min-w-0">
          <div className="min-w-0">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Business Name *</label>
            <input 
              type="text" 
              required
              value={invBusinessName} 
              onChange={(e) => setInvBusinessName(e.target.value)}
              className="w-full bg-transparent border-b border-charcoal/20 py-2 md:py-3 outline-none focus:border-[#C4A47C] transition-colors text-[10px] md:text-sm"
              placeholder="Alangaram Imitation Jewellery"
            />
          </div>

          <div className="min-w-0">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Authorized Signatory Name</label>
            <input 
              type="text" 
              value={invSignatory} 
              onChange={(e) => setInvSignatory(e.target.value)}
              className="w-full bg-transparent border-b border-charcoal/20 py-2 md:py-3 outline-none focus:border-[#C4A47C] transition-colors text-[10px] md:text-sm"
              placeholder="Authorized Signatory"
            />
          </div>

          <div className="min-w-0 md:col-span-2">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Store Address</label>
            <textarea 
              rows={2}
              value={invAddress} 
              onChange={(e) => setInvAddress(e.target.value)}
              className="w-full bg-transparent border border-charcoal/20 rounded-lg p-3 outline-none focus:border-[#C4A47C] transition-colors text-[10px] md:text-sm resize-none"
              placeholder="50 Thilagar Street, Adivaram, Palani, Tamil Nadu 624601"
            />
          </div>

          <div className="min-w-0">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">GSTIN (Optional)</label>
            <input 
              type="text" 
              value={invGst} 
              onChange={(e) => setInvGst(e.target.value.toUpperCase())}
              className="w-full bg-transparent border-b border-charcoal/20 py-2 md:py-3 outline-none focus:border-[#C4A47C] transition-colors text-[10px] md:text-sm uppercase font-mono"
              placeholder="22AAAAA0000A1Z5"
            />
            <p className="text-[9px] md:text-xs text-charcoal/40 mt-1">15-digit GST identification number</p>
          </div>

          <div className="min-w-0">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">PAN (Optional)</label>
            <input 
              type="text" 
              value={invPan} 
              onChange={(e) => setInvPan(e.target.value.toUpperCase())}
              className="w-full bg-transparent border-b border-charcoal/20 py-2 md:py-3 outline-none focus:border-[#C4A47C] transition-colors text-[10px] md:text-sm uppercase font-mono"
              placeholder="ABCDE1234F"
            />
            <p className="text-[9px] md:text-xs text-charcoal/40 mt-1">10-character Permanent Account Number</p>
          </div>
        </div>

        <div className="pt-4 border-t border-charcoal/10 flex items-center justify-between">
          <button 
            type="submit" 
            disabled={settingsLoading || isInitialLoading || loadFailed}
            className="btn-luxury btn-luxury-solid px-8 py-3 text-xs md:text-sm flex items-center gap-2 disabled:opacity-50"
          >
            {settingsLoading && <Loader2 size={16} className="animate-spin" />}
            Save Settings
          </button>
          {loadFailed && (
            <p className="text-red-500 text-xs font-medium">Save disabled due to load error</p>
          )}
        </div>
      </form>
    </div>
  );
};

export default AdminInvoiceSettings;
