import { useState, useEffect, useRef } from 'react';
import { collection, query, orderBy, onSnapshot, limit, doc, getDoc, getDocs, startAfter, where, updateDoc, runTransaction, serverTimestamp, arrayUnion, type QueryDocumentSnapshot, type DocumentData } from 'firebase/firestore';
import { db } from '../../config/firebase';
import { useAuth } from '../../context/AuthContext';
import { Loader2, ArrowLeft, PackageOpen, ChevronDown, Download, Search, AlertCircle, X } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { parsePrice, formatPrice } from '../../utils/price';
import { isPaymentNotCompleted } from '../../utils/orders';

const formatOrderDateIST = (ts: any): string => {
  if (!ts) return 'N/A';
  let date: Date;
  if (typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else if (typeof ts.seconds === 'number') {
    date = new Date(ts.seconds * 1000);
  } else {
    date = new Date(ts);
  }
  return isNaN(date.getTime())
    ? 'N/A'
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
};

const fetchProductSkus = async (items: any[]): Promise<Record<string, string>> => {
  const uniqueIds = Array.from(
    new Set((items || []).map(item => String(item.productId ?? item.id)).filter(Boolean))
  );
  const skuMap: Record<string, string> = {};
  await Promise.all(
    uniqueIds.map(async (docId) => {
      try {
        const productSnap = await getDoc(doc(db, 'products', docId));
        if (productSnap.exists() && productSnap.data().productId) {
          skuMap[docId] = String(productSnap.data().productId);
        }
      } catch {
        console.error('Failed to fetch product ID for', docId);
      }
    })
  );
  return skuMap;
};

const CONFIRMABLE_STATUSES = ['Pending Payment', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout'];

const formatConfirmedBy = (confirmedBy?: string): string => {
  switch (confirmedBy) {
    case 'client-verify': return 'Customer payment';
    case 'webhook': return 'Razorpay webhook';
    case 'reconcile': return 'Auto-reconcile';
    case 'manual-admin': return 'Manual by admin';
    default: return confirmedBy || '';
  }
};

const AdminManageOrders = () => {
  const { currentUser } = useAuth();
  const [adminOrders, setAdminOrders] = useState<any[]>([]);
  const [olderOrders, setOlderOrders] = useState<any[]>([]);
  const [searchedOrders, setSearchedOrders] = useState<any[]>([]);
  const [liveLastDoc, setLiveLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [olderLastDoc, setOlderLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreOrders, setHasMoreOrders] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [selectedAdminOrder, setSelectedAdminOrder] = useState<any>(null);
  const [resolvedSkus, setResolvedSkus] = useState<Record<string, string>>({});
  const [fetchingProducts, setFetchingProducts] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('Paid only');
  const [searchQuery, setSearchQuery] = useState('');
  const lastRemoteSearchRef = useRef<string>('');

  const selectedOrderId = selectedAdminOrder?.id;
  const selectedOrderItemsRef = useRef<any[]>([]);

  useEffect(() => {
    selectedOrderItemsRef.current = selectedAdminOrder?.items || [];
  }, [selectedAdminOrder]);

  useEffect(() => {
    let active = true;
    const items = selectedOrderItemsRef.current;
    if (!selectedOrderId || items.length === 0) {
      setResolvedSkus({});
      return;
    }
    fetchProductSkus(items).then(skuMap => {
      if (active) setResolvedSkus(skuMap);
    });
    return () => { active = false; };
  }, [selectedOrderId]);
  useEffect(() => {
    setShowManualPayForm(false);
    setManualPaymentId('');
    setManualPayError(null);
    setGlobalError(null);
  }, [selectedOrderId]);

  useEffect(() => {
    const interval = setInterval(() => {
      setAgeTick(t => t + 1);
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const [, setAgeTick] = useState(0);
  const [successPopup, setSuccessPopup] = useState<string | null>(null);
  const [showManualPayForm, setShowManualPayForm] = useState(false);
  const [manualPaymentId, setManualPaymentId] = useState('');
  const [manualPayLoading, setManualPayLoading] = useState(false);
  const [manualPayError, setManualPayError] = useState<string | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [deliverConfirmOpen, setDeliverConfirmOpen] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [resolvingAttention, setResolvingAttention] = useState(false);
  const [refundNotice, setRefundNotice] = useState<{ note?: string | null; stockNote?: string | null; skippedProductIds?: string[]; paymentId?: string } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setDeliverConfirmOpen(false);
      setCancelModalOpen(false);
      setRefundNotice(null);
      setSuccessPopup(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const executeStatusTransition = async (targetStatus: string) => {
    if (!selectedAdminOrder || updatingStatus) return;
    const orderId = selectedAdminOrder.id;
    const expectedStatus = selectedAdminOrder.status;
    setUpdatingStatus(true);
    setGlobalError(null);
    try {
      const orderRef = doc(db, 'orders', orderId);
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(orderRef);
        if (!snap.exists()) {
          throw new Error('Order not found');
        }
        if (snap.data().status !== expectedStatus) {
          throw new Error('Order was changed by someone else, refresh');
        }
        tx.update(orderRef, {
          status: targetStatus,
          updatedAt: serverTimestamp(),
          statusHistory: arrayUnion({
            status: targetStatus,
            at: new Date().toISOString(),
            by: currentUser?.email || 'admin'
          })
        });
      });
      setSelectedAdminOrder((prev: any) => (prev && prev.id === orderId ? { ...prev, status: targetStatus } : prev));
      setOlderOrders(prev => prev.map(o => (o.id === orderId ? { ...o, status: targetStatus } : o)));
      setSearchedOrders(prev => prev.map(o => (o.id === orderId ? { ...o, status: targetStatus } : o)));
      setDeliverConfirmOpen(false);
      setSuccessPopup(`Status updated to "${targetStatus}"`);
    } catch (err: any) {
      setDeliverConfirmOpen(false);
      setGlobalError(
        err?.message === 'Order was changed by someone else, refresh'
          ? err.message
          : 'Failed to update status'
      );
    } finally {
      setUpdatingStatus(false);
    }
  };
  useEffect(() => {
    setFetchingProducts(true);
    setGlobalError(null);
    const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(200));
    const unsubscribe = onSnapshot(q, (snap) => {
      const loaded = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setAdminOrders(loaded);
      setLiveLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMoreOrders(prev => (olderLastDoc ? prev : snap.docs.length === 200));
      setFetchingProducts(false);
      setSelectedAdminOrder((prev: any) => {
        if (!prev) return null;
        const updated = loaded.find((o: any) => o.id === prev.id);
        return updated || prev;
      });
    }, (error) => {
      console.error("Error subscribing to orders:", error);
      setGlobalError("Failed to fetch orders from database.");
      setFetchingProducts(false);
    });

    return () => unsubscribe();
  }, [olderLastDoc]);

  const loadOlderOrders = async () => {
    const cursor = olderLastDoc || liveLastDoc;
    if (!cursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const olderQ = query(
        collection(db, 'orders'),
        orderBy('createdAt', 'desc'),
        startAfter(cursor),
        limit(200)
      );
      const snap = await getDocs(olderQ);
      const loaded = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setOlderOrders(prev => {
        const seen = new Set(prev.map(o => o.id));
        const next = [...prev];
        for (const ord of loaded) {
          if (!seen.has(ord.id)) {
            seen.add(ord.id);
            next.push(ord);
          }
        }
        return next;
      });
      if (snap.docs.length > 0) {
        setOlderLastDoc(snap.docs[snap.docs.length - 1]);
      }
      setHasMoreOrders(snap.docs.length === 200);
    } catch (err) {
      console.error('Error loading older orders:', err);
      setGlobalError('Failed to load older orders.');
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      lastRemoteSearchRef.current = '';
      setSearchedOrders([]);
      return;
    }
    const qLower = trimmed.toLowerCase();
    const matchesOrderList = (ord: any) =>
      (ord.orderId || '').toLowerCase().includes(qLower) ||
      (ord.customerInfo?.name || '').toLowerCase().includes(qLower) ||
      (ord.customerInfo?.phone || '').toLowerCase().includes(qLower);

    const anyLoadedMatch =
      adminOrders.some(matchesOrderList) || olderOrders.some(matchesOrderList);
    if (anyLoadedMatch || lastRemoteSearchRef.current === trimmed) {
      return;
    }

    lastRemoteSearchRef.current = trimmed;
    let active = true;
    getDocs(query(collection(db, 'orders'), where('orderId', '==', trimmed)))
      .then(snap => {
        if (!active) return;
        setSearchedOrders(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      })
      .catch(err => {
        console.error('Order ID fallback lookup failed:', err);
      });
    return () => { active = false; };
  }, [searchQuery, adminOrders, olderOrders]);

  const handleDownloadInvoice = async (order: any) => {
    try {
      // Fetch invoice settings
      const settingsSnap = await getDoc(doc(db, 'settings', 'invoice'));
      const settings = settingsSnap.exists() ? settingsSnap.data() : {};
      
      const businessName = settings.businessName || 'Alangaram Imitation Jewellery';
      const address = settings.address || '50 Thilagar Street, Adivaram, Palani, Tamil Nadu 624601';
      const gstNumber = settings.gstNumber || '';
      const panNumber = settings.panNumber || '';
      const signatoryName = settings.signatoryName || 'Authorized Signatory';
      
      const docPdf = new jsPDF();
      const pageWidth = docPdf.internal.pageSize.getWidth();
      
      // Load Logo Image
      const img = new Image();
      img.src = '/Mock-Images/invoice-logo.png';
      
      // Wait for image to load to include in PDF
      await new Promise((resolve) => {
        img.onload = resolve;
        img.onerror = resolve; // Fallback if image fails to load
      });

      // Compress logo to reduce PDF size significantly
      let compressedLogo: string | null = null;
      if (img.width > 0) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        // Downscale to 200px max dimension for lightweight PDF embedding
        const maxDim = 200;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxDim) { height = height * (maxDim / width); width = maxDim; }
        } else {
          if (height > maxDim) { width = width * (maxDim / height); height = maxDim; }
        }
        canvas.width = width;
        canvas.height = height;
        if (ctx) {
          ctx.fillStyle = "#FFFFFF"; // JPEG doesn't support transparency, fill white
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          compressedLogo = canvas.toDataURL('image/jpeg', 0.8); // 80% quality JPEG
        }
      }

      // Header: Business Name & Title
      let xOffset = 14;
      if (compressedLogo) {
        docPdf.addImage(compressedLogo, 'JPEG', 14, 13, 12, 12);
        xOffset = 30; // Shift business name to the right of the logo
      }

      docPdf.setFontSize(20);
      docPdf.setFont('helvetica', 'bold');
      const splitBusinessName = docPdf.splitTextToSize(businessName, (pageWidth / 2) - 10);
      docPdf.text(splitBusinessName, xOffset, 18);
      
      docPdf.setFontSize(14);
      docPdf.text('Tax Invoice / Bill of Supply', pageWidth - 14, 20, { align: 'right' });
      
      docPdf.setFontSize(10);
      docPdf.setFont('helvetica', 'normal');
      docPdf.text('(Original for Recipient)', pageWidth - 14, 26, { align: 'right' });

      // Sold By / Billing Address (Left) & Shipping Address (Right)
      docPdf.setFontSize(10);
      docPdf.setFont('helvetica', 'bold');
      docPdf.text('Sold By:', 14, 40);
      docPdf.text('Shipping Address:', pageWidth - 14, 40, { align: 'right' });
      
      docPdf.setFont('helvetica', 'normal');
      
      let leftY = 46;
      docPdf.text(businessName, 14, leftY);
      leftY += 5;
      docPdf.text('alangaramimitationjewellery@gmail.com', 14, leftY);
      leftY += 5;
      
      const splitAddress = docPdf.splitTextToSize(address, pageWidth / 2 - 20);
      docPdf.text(splitAddress, 14, leftY);
      leftY += (splitAddress.length * 5);
      
      const { name, address: shippingAddr, district, state, pincode, phone } = order.customerInfo || {};
      const fullShipping = `${name}\n${shippingAddr}, ${district}\n${state} - ${pincode}\nPhone: ${phone}`;
      const splitShipping = docPdf.splitTextToSize(fullShipping, pageWidth / 2 - 20);
      
      // align: 'right' is tricky with multi-line, so we right-align the block
      let yShipping = 46;
      splitShipping.forEach((line: string) => {
        docPdf.text(line, pageWidth - 14, yShipping, { align: 'right' });
        yShipping += 5;
      });

      // Ensure we start below whichever is longer: Billing or Shipping address
      let currentY = Math.max(leftY, yShipping) + 10;
      
      // Tax Details (if present)
      if (panNumber || gstNumber) {
        docPdf.setFont('helvetica', 'bold');
        if (panNumber) {
          docPdf.text(`PAN No:`, 14, currentY);
          docPdf.setFont('helvetica', 'normal');
          docPdf.text(panNumber, 35, currentY);
          currentY += 5;
        }
        if (gstNumber) {
          docPdf.setFont('helvetica', 'bold');
          docPdf.text(`GST Registration No:`, 14, currentY);
          docPdf.setFont('helvetica', 'normal');
          docPdf.text(gstNumber, 55, currentY);
          currentY += 5;
        }
      }

      // Order Details
      currentY += 5;
      docPdf.setFont('helvetica', 'bold');
      docPdf.text(`Order Number:`, 14, currentY);
      docPdf.setFont('helvetica', 'normal');
      docPdf.text(order.orderId || '', 45, currentY);
      
      const invoiceDateStr = formatOrderDateIST(order.paidAt || order.createdAt);
      docPdf.setFont('helvetica', 'bold');
      docPdf.text(`Invoice Date:  ${invoiceDateStr}`, pageWidth - 14, currentY, { align: 'right' });

      currentY += 5;
      docPdf.setFont('helvetica', 'bold');
      docPdf.text(`Order Date:`, 14, currentY);
      docPdf.setFont('helvetica', 'normal');
      docPdf.text(formatOrderDateIST(order.createdAt), 45, currentY);
      
      currentY += 10;

      // Fetch the actual custom Product IDs from the products collection
      const skuMap = await fetchProductSkus(order.items || []);
      const enrichedItems = (order.items || []).map((item: any) => {
        const docId = String(item.productId ?? item.id);
        return { ...item, realSku: skuMap[docId] || item.productId || item.id };
      });

      // Table for Items
      const tableData = enrichedItems.map((item: any, index: number) => {
        const priceNum = parsePrice(item.price);
        const qtyNum = Number(item.quantity || 1);
        
        return [
          index + 1,
          `${item.name}${item.size ? ` (Size: ${item.size})` : ''}\nProduct ID: ${item.realSku}`,
          `Rs. ${priceNum.toLocaleString('en-IN')}`,
          qtyNum,
          `Rs. ${(priceNum * qtyNum).toLocaleString('en-IN')}`
        ];
      });

      if (order.shippingCost > 0) {
        tableData.push([
          tableData.length + 1,
          'Shipping Fee',
          `Rs. ${order.shippingCost.toLocaleString('en-IN')}`,
          1,
          `Rs. ${order.shippingCost.toLocaleString('en-IN')}`
        ]);
      }

      // @ts-ignore
      autoTable(docPdf, {
        startY: currentY,
        head: [['Sl. No', 'Description', 'Unit Price', 'Qty', 'Total Amount']],
        body: tableData,
        theme: 'grid',
        headStyles: { fillColor: [200, 200, 200], textColor: [0, 0, 0], fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 }
      });

      // @ts-ignore
      const finalY = docPdf.lastAutoTable.finalY || currentY + 20;
      const pageHeight = docPdf.internal.pageSize.getHeight();
      let footerY = finalY;
      if (finalY + 40 > pageHeight) {
        docPdf.addPage();
        footerY = 20;
      }

      // Total
      docPdf.setFontSize(10);
      docPdf.setFont('helvetica', 'bold');
      // @ts-ignore
      docPdf.text('TOTAL:', 14, footerY + 6);
      
      const totalNum = parsePrice(order.totalAmount);
      docPdf.text(`Rs. ${totalNum.toLocaleString('en-IN')}`, pageWidth - 14, footerY + 6, { align: 'right' });
      
      docPdf.line(14, footerY + 8, pageWidth - 14, footerY + 8);

      // Left Footer (Notes & Policy)
      docPdf.setFontSize(9);
      docPdf.setFont('helvetica', 'bold');
      docPdf.text('Thank you for shopping with us!', 14, footerY + 16);
      docPdf.setFontSize(8);
      docPdf.setFont('helvetica', 'normal');
      docPdf.setTextColor(100, 100, 100);
      docPdf.text('Note: We do not offer returns. In case of damaged products,', 14, footerY + 22);
      docPdf.text('please contact us via WhatsApp within 24 hours of delivery.', 14, footerY + 26);
      docPdf.setTextColor(0, 0, 0);
      
      docPdf.setFont('helvetica', 'bold');
      docPdf.text('Website: alangaramimitationjewellery.vercel.app', 14, footerY + 32);

      // Signatory (Right)
      docPdf.setFontSize(10);
      docPdf.setFont('helvetica', 'bold');
      docPdf.text(`For ${businessName}:`, pageWidth - 14, footerY + 20, { align: 'right' });
      docPdf.setFont('helvetica', 'normal');
      docPdf.text(signatoryName, pageWidth - 14, footerY + 26, { align: 'right' });

      // Save
      docPdf.save(`Invoice_${order.orderId || 'Download'}.pdf`);

      // Mark as downloaded in Firestore
      if (!order.invoiceDownloaded) {
        try {
          await updateDoc(doc(db, 'orders', order.id), { invoiceDownloaded: true });
          setAdminOrders(prev => prev.map(o => o.id === order.id ? { ...o, invoiceDownloaded: true } : o));
          setOlderOrders(prev => prev.map(o => o.id === order.id ? { ...o, invoiceDownloaded: true } : o));
          setSearchedOrders(prev => prev.map(o => o.id === order.id ? { ...o, invoiceDownloaded: true } : o));
          setSelectedAdminOrder((prev: any) => (prev && prev.id === order.id ? { ...prev, invoiceDownloaded: true } : prev));
        } catch (flagErr) {
          console.error('Invoice downloaded, but failed to update invoiceDownloaded flag:', flagErr);
          setGlobalError('Invoice downloaded, but failed to update download status.');
        }
      }

    } catch (err) {
      console.error("Error generating invoice:", err);
      alert("Failed to generate PDF. Check console.");
    }
  };

  const handleConfirmManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdminOrder) return;
    const trimmed = manualPaymentId.trim();
    if (!trimmed.startsWith('pay_')) {
      setManualPayError("Payment ID must start with 'pay_'");
      return;
    }

    setManualPayLoading(true);
    setManualPayError(null);
    try {
      const token = await currentUser?.getIdToken();
      const res = await fetch('/api/admin-confirm-payment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          firebase_order_id: selectedAdminOrder.id,
          razorpay_payment_id: trimmed
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to mark order as paid');
      }

      setSuccessPopup(data.alreadyPaid ? "This order was already paid" : "Order marked as paid manually!");
      setShowManualPayForm(false);
      setManualPaymentId('');
    } catch (err: any) {
      console.error("Failed to mark order as paid manually:", err);
      setManualPayError(err.message || "Failed to mark order as paid manually");
    } finally {
      setManualPayLoading(false);
    }
  };

  const FORWARD_STATUS_TRANSITIONS: Record<string, string> = {
    'Order Confirmed': 'Shipping',
    'Shipping': 'Ready to Deliver',
    'Ready to Deliver': 'Delivered Successfully'
  };

  const getAllowedStatusTransitions = (order: any): string[] => {
    if (!order) return [];
    const status = order.status;
    const isPaid = Boolean(order.transactionId);

    // Terminal statuses
    if (['Delivered Successfully', 'Cancelled'].includes(status)) {
      return [];
    }

    // Unpaid orders cannot be set to fulfilment statuses from the dropdown
    if (!isPaid) {
      return ['Cancelled'];
    }

    // Paid orders: forward next step + Cancelled
    const allowed = [];
    const nextForward = FORWARD_STATUS_TRANSITIONS[status];
    if (nextForward) {
      allowed.push(nextForward);
    }
    allowed.push('Cancelled');
    return allowed;
  };

  const handleCancelOrder = async () => {
    if (!selectedAdminOrder) return;
    setCancelling(true);
    try {
      const token = await currentUser?.getIdToken();
      const res = await fetch('/api/admin-cancel-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          firebase_order_id: selectedAdminOrder.id
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel order');
      }

      if (data.refundNote || data.stockNote || (Array.isArray(data.skippedProductIds) && data.skippedProductIds.length > 0)) {
        setRefundNotice({
          note: data.refundNote || null,
          stockNote: data.stockNote || null,
          skippedProductIds: Array.isArray(data.skippedProductIds) ? data.skippedProductIds : [],
          paymentId: data.transactionId
        });
      } else {
        setSuccessPopup('Order cancelled successfully!');
      }
      setCancelModalOpen(false);
    } catch (err: any) {
      console.error('Cancel order error:', err);
      setGlobalError(err.message || 'Failed to cancel order');
    } finally {
      setCancelling(false);
    }
  };

  const handleMarkAttentionResolved = async () => {
    if (!selectedAdminOrder || resolvingAttention) return;
    const orderId = selectedAdminOrder.id;
    setResolvingAttention(true);
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        attentionResolvedAt: serverTimestamp()
      });
      const resolvedStamp = new Date();
      setAdminOrders(prev => prev.map(o => (o.id === orderId ? { ...o, attentionResolvedAt: resolvedStamp } : o)));
      setOlderOrders(prev => prev.map(o => (o.id === orderId ? { ...o, attentionResolvedAt: resolvedStamp } : o)));
      setSearchedOrders(prev => prev.map(o => (o.id === orderId ? { ...o, attentionResolvedAt: resolvedStamp } : o)));
      setSelectedAdminOrder((prev: any) => (prev && prev.id === orderId ? { ...prev, attentionResolvedAt: resolvedStamp } : prev));
      setSuccessPopup('Order marked as resolved.');
    } catch (err) {
      console.error('Failed to mark order resolved:', err);
      setGlobalError('Failed to mark order as resolved.');
    } finally {
      setResolvingAttention(false);
    }
  };

  const needsAttention = (order: any): boolean => {
    if (order?.attentionResolvedAt) return false;
    return Boolean(
      order.paymentMismatch ||
      (Array.isArray(order.paymentMismatches) && order.paymentMismatches.length > 0) ||
      order.verificationError ||
      (Array.isArray(order.extraPayments) && order.extraPayments.length > 0) ||
      order.stockIssue
    );
  };

  const getAdminStatusBadge = (order: any) => {
    const isPaid = Boolean(order.transactionId);
    const isUncompleted = isPaymentNotCompleted(order);
    const status = isUncompleted ? 'Payment not completed' : (order.status || '');
    let colorClass = 'text-gray-700 bg-gray-100 border-gray-200';

    if (isUncompleted) {
      colorClass = 'text-gray-700 bg-gray-100 border-gray-200';
    } else if (['Order Confirmed', 'Delivered Successfully'].includes(status)) {
      colorClass = 'text-green-700 bg-green-50 border-green-200';
    } else if (['Shipping', 'Ready to Deliver'].includes(status)) {
      colorClass = 'text-blue-700 bg-blue-50 border-blue-200';
    } else if (status === 'Pending Payment') {
      colorClass = 'text-amber-700 bg-amber-50 border-amber-200';
    } else if (['Payment Failed', 'Payment Cancelled', 'Payment Timeout', 'Cancelled'].includes(status)) {
      colorClass = 'text-red-700 bg-red-50 border-red-200';
    }

    return (
      <div className="flex flex-wrap items-center gap-1.5 justify-end">
        {needsAttention(order) && (
          <span className="bg-red-100 text-red-700 border border-red-300 px-2 py-0.5 rounded text-[10px] font-bold">
            Needs attention
          </span>
        )}
        {!isPaid && (
          <span className="bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded text-[10px] font-bold">
            UNPAID
          </span>
        )}
        {order.manuallyVerified && (
          <span className="bg-purple-100 text-purple-800 border border-purple-200 px-2 py-0.5 rounded text-[10px] font-semibold">
            Manually verified
          </span>
        )}
        {order.confirmedBy && (
          <span className="bg-gray-100 text-gray-700 border border-gray-200 px-2 py-0.5 rounded text-[10px]">
            {formatConfirmedBy(order.confirmedBy)}
          </span>
        )}
        <span className={`px-2 py-0.5 rounded text-[10px] md:text-xs font-semibold border ${colorClass}`}>
          {status}
        </span>
      </div>
    );
  };

  const allCombinedOrders = (() => {
    const seen = new Set<string>();
    const combined: any[] = [];
    for (const o of [...adminOrders, ...olderOrders, ...searchedOrders]) {
      if (!seen.has(o.id)) {
        seen.add(o.id);
        combined.push(o);
      }
    }
    return combined;
  })();

  const displayedOrders = allCombinedOrders.filter(order => {
    let matchesStatus = true;
    if (statusFilter === 'Paid only') {
      matchesStatus = Boolean(order.transactionId);
    } else if (statusFilter === 'Needs attention') {
      matchesStatus = needsAttention(order);
    } else if (statusFilter === 'Payment not completed') {
      matchesStatus = isPaymentNotCompleted(order);
    } else if (statusFilter !== 'All Orders') {
      matchesStatus = order.status === statusFilter;
    }
    const qLower = searchQuery.trim().toLowerCase();
    const matchesSearch = !qLower ||
      (order.orderId || '').toLowerCase().includes(qLower) ||
      (order.customerInfo?.name || '').toLowerCase().includes(qLower) ||
      (order.customerInfo?.phone || '').toLowerCase().includes(qLower);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="animate-fade-in bg-white/40 p-4 md:p-8 rounded-2xl border border-charcoal/5 shadow-sm backdrop-blur-sm min-h-[500px]">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4 min-w-0">
        <h2 className="font-serif text-2xl text-charcoal">Manage Orders</h2>
        {!selectedAdminOrder && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] md:text-xs text-charcoal/60 uppercase tracking-widest font-medium">Filter:</span>
            
            <div 
              className="relative z-50 min-w-[180px]"
              tabIndex={0}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setIsFilterDropdownOpen(false);
                }
              }}
            >
              <button 
                type="button"
                aria-expanded={isFilterDropdownOpen}
                onClick={() => setIsFilterDropdownOpen(!isFilterDropdownOpen)}
                className={`text-[10px] md:text-sm bg-white border ${isFilterDropdownOpen ? 'border-[#C4A47C]' : 'border-charcoal/20'} rounded px-3 py-1.5 md:py-2 outline-none cursor-pointer flex justify-between items-center transition-colors w-full`}
              >
                <span className="text-charcoal font-medium">
                  {statusFilter}
                </span>
                <ChevronDown size={14} className={`text-charcoal/40 transition-transform ${isFilterDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              
              {isFilterDropdownOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-charcoal/10 rounded-md shadow-lg overflow-hidden z-[100] animate-fade-in origin-top">
                  {[
                    "Paid only",
                    "Needs attention",
                    "Payment not completed",
                    "All Orders",
                    "Pending Payment",
                    "Payment Cancelled",
                    "Payment Failed",
                    "Payment Timeout",
                    "Order Confirmed",
                    "Shipping",
                    "Ready to Deliver",
                    "Delivered Successfully",
                    "Cancelled"
                  ].map(status => (
                    <button 
                      type="button"
                      key={status} 
                      onClick={() => {
                        setStatusFilter(status);
                        setIsFilterDropdownOpen(false);
                      }}
                      className={`w-full text-left px-3 md:px-4 py-2 text-[10px] md:text-sm cursor-pointer transition-colors ${statusFilter === status ? 'bg-cream font-medium text-[#C4A47C]' : 'text-charcoal/80 hover:bg-cream/50'}`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              )}
            </div>

          </div>
        )}
      </div>
      
      {!selectedAdminOrder && (
        <div className="mb-6 relative w-full md:w-1/2 min-w-0">
          <div className="absolute inset-y-0 left-0 pl-3 md:pl-4 flex items-center pointer-events-none">
            <Search size={16} className="text-charcoal/40 md:w-[18px] md:h-[18px]" />
          </div>
          <input
            type="text"
            placeholder="Search by Order ID, name, or phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-white border border-charcoal/10 rounded-xl pl-10 md:pl-12 pr-4 py-2.5 md:py-3 text-[10px] md:text-sm text-charcoal outline-none focus:border-[#C4A47C] transition-colors shadow-sm"
          />
        </div>
      )}

      {globalError && (
        <div className="mb-8 p-4 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-3 text-red-700 shadow-sm min-w-0">
          <p className="font-medium text-[10px] md:text-sm">{globalError}</p>
          <button
            type="button"
            onClick={() => setGlobalError(null)}
            aria-label="Dismiss error"
            className="text-red-500 hover:text-red-700 p-1 rounded transition-colors flex-shrink-0"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {fetchingProducts ? (
        <div className="py-24 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-[#C4A47C]" /></div>
      ) : selectedAdminOrder ? (
        <div className="space-y-6 animate-fade-in">
          <div className="flex flex-wrap justify-between items-center mb-2 gap-3">
            <button onClick={() => setSelectedAdminOrder(null)} className="flex items-center gap-2 text-charcoal/70 hover:text-charcoal font-medium transition-colors text-[10px] md:text-sm">
              <ArrowLeft size={20} /> Back to Orders
            </button>
            
            <div className="flex items-center gap-2">
              {!selectedAdminOrder.transactionId && CONFIRMABLE_STATUSES.includes(selectedAdminOrder.status) && !showManualPayForm && (
                <button 
                  onClick={() => {
                    setShowManualPayForm(true);
                    setManualPayError(null);
                    setManualPaymentId('');
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 md:px-4 py-2 rounded font-medium text-[10px] md:text-sm transition-colors shadow-sm"
                >
                  Mark as Paid Manually
                </button>
              )}
              
              <button 
                disabled={!selectedAdminOrder.transactionId}
                onClick={() => handleDownloadInvoice(selectedAdminOrder)}
                className={`flex items-center gap-2 px-4 py-2 rounded font-medium text-[10px] md:text-sm transition-colors ${
                  !selectedAdminOrder.transactionId
                    ? 'bg-gray-200 text-gray-400 cursor-not-allowed border border-gray-300'
                    : selectedAdminOrder.invoiceDownloaded 
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700' 
                    : 'bg-[#C4A47C] text-white hover:bg-[#A38766]'
                }`}
                title={!selectedAdminOrder.transactionId ? "Invoice can only be downloaded for paid orders" : undefined}
              >
                <Download size={16} />
                {!selectedAdminOrder.transactionId ? 'Invoice (Unpaid)' : selectedAdminOrder.invoiceDownloaded ? 'Already Downloaded (Download Again)' : 'Download Invoice'}
              </button>
            </div>
          </div>

          {showManualPayForm && !selectedAdminOrder.transactionId && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 md:p-5 text-charcoal">
              <h4 className="font-medium text-emerald-900 text-xs md:text-sm mb-2">Mark as Paid Manually</h4>
              <form onSubmit={handleConfirmManualPayment} className="flex flex-col sm:flex-row gap-2 items-start sm:items-center">
                <input
                  type="text"
                  required
                  placeholder="Razorpay Payment ID (e.g. pay_...)"
                  value={manualPaymentId}
                  onChange={(e) => setManualPaymentId(e.target.value)}
                  className="px-3 py-1.5 border border-emerald-300 rounded text-xs md:text-sm focus:outline-none focus:border-emerald-600 flex-1 min-w-[200px]"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={manualPayLoading || !manualPaymentId.trim()}
                    className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-1.5 rounded text-xs md:text-sm font-medium transition-colors flex items-center gap-1.5"
                  >
                    {manualPayLoading && <Loader2 size={14} className="animate-spin" />}
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowManualPayForm(false);
                      setManualPayError(null);
                      setManualPaymentId('');
                    }}
                    className="bg-gray-200 hover:bg-gray-300 text-charcoal px-3 py-1.5 rounded text-xs md:text-sm font-medium transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </form>
              {manualPayError && (
                <p className="text-red-600 text-xs mt-2 font-medium">{manualPayError}</p>
              )}
            </div>
          )}

          {needsAttention(selectedAdminOrder) && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 md:p-5 text-red-900 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-red-800 text-sm md:text-base">
                  <AlertCircle size={20} className="text-red-600 flex-shrink-0" />
                  <span>Action Required: Order Needs Attention</span>
                </div>
                <button
                  type="button"
                  disabled={resolvingAttention}
                  onClick={handleMarkAttentionResolved}
                  className="bg-white hover:bg-red-100 text-red-800 border border-red-300 px-3 py-1 rounded text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  {resolvingAttention ? 'Resolving...' : 'Mark resolved'}
                </button>
              </div>

              {(selectedAdminOrder.paymentMismatch || (Array.isArray(selectedAdminOrder.paymentMismatches) && selectedAdminOrder.paymentMismatches.length > 0)) && (() => {
                const mismatches = Array.isArray(selectedAdminOrder.paymentMismatches) && selectedAdminOrder.paymentMismatches.length > 0
                  ? selectedAdminOrder.paymentMismatches
                  : [selectedAdminOrder.paymentMismatch];
                return (
                  <div className="text-xs md:text-sm bg-white/80 p-3 rounded border border-red-200 space-y-2">
                    <p className="font-semibold text-red-800">Payment Amount Mismatch:</p>
                    {mismatches.map((m: any, idx: number) => (
                      <div key={idx} className="space-y-0.5 border-t first:border-t-0 border-red-100 pt-1 first:pt-0">
                        <p>
                          Paid: <span className="font-bold">₹{((m.paidPaise || 0) / 100).toLocaleString('en-IN')}</span> (Expected: <span className="font-bold">₹{((m.expectedPaise || 0) / 100).toLocaleString('en-IN')}</span>)
                        </p>
                        {m.paymentId && (
                          <p className="text-xs text-charcoal/70">Payment ID: <span className="font-mono">{m.paymentId}</span></p>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}

              {selectedAdminOrder.verificationError && (
                <div className="text-xs md:text-sm bg-white/80 p-3 rounded border border-red-200 space-y-1">
                  <p className="font-semibold text-red-800">Verification Failure Reason:</p>
                  <p className="text-red-700 font-mono text-xs">{selectedAdminOrder.verificationError}</p>
                </div>
              )}

              {Array.isArray(selectedAdminOrder.extraPayments) && selectedAdminOrder.extraPayments.length > 0 && (
                <div className="text-xs md:text-sm bg-white/80 p-3 rounded border border-red-200 space-y-2">
                  <p className="font-semibold text-red-800">Extra Duplicate Payments Received:</p>
                  <div className="space-y-1">
                    {selectedAdminOrder.extraPayments.map((p: any, idx: number) => {
                      const paymentId = typeof p === 'string' ? p : (p?.paymentId || 'Unknown');
                      const amount = typeof p === 'object' && p?.amount != null ? Number(p.amount) : null;
                      const dateStr = typeof p === 'object' && p?.at ? formatOrderDateIST(p.at) : null;
                      return (
                        <div key={idx} className="flex flex-wrap items-center justify-between gap-2 bg-red-50 px-3 py-1.5 rounded border border-red-200 text-xs">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-mono font-medium">{paymentId}</span>
                            {amount != null && (
                              <span className="font-semibold text-red-900">₹{amount.toLocaleString('en-IN')}</span>
                            )}
                            {dateStr && dateStr !== 'N/A' && (
                              <span className="text-red-700/80 text-[11px]">{dateStr}</span>
                            )}
                          </div>
                          <span className="bg-red-600 text-white px-2 py-0.5 rounded text-[10px] font-bold">
                            Refund in Razorpay
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedAdminOrder.stockIssue && (
                <div className="text-xs md:text-sm bg-white/80 p-3 rounded border border-red-200 space-y-1">
                  <p className="font-semibold text-red-800">Stock Depletion Issue:</p>
                  <p className="text-red-700">Inventory was depleted before or during order confirmation. One or more items require manual stock check or fulfillment.</p>
                </div>
              )}
            </div>
          )}

          {selectedAdminOrder.status === 'Cancelled' && selectedAdminOrder.transactionId && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 md:p-5 text-amber-900 text-xs md:text-sm space-y-1">
              <p className="font-semibold flex items-center gap-1.5 text-amber-800">
                <AlertCircle size={16} className="text-amber-600 flex-shrink-0" />
                Manual Refund Required
              </p>
              <p>This order was paid with Razorpay. Razorpay refund must be done manually in the Razorpay dashboard for:</p>
              <p className="font-mono font-bold text-xs bg-white/80 p-2 rounded border border-amber-200 inline-block select-all">
                Payment ID: {selectedAdminOrder.transactionId}
              </p>
            </div>
          )}
          
          <div className="bg-white border border-charcoal/10 rounded-xl shadow-sm overflow-hidden">
            <div className="bg-[#FAF8F5] px-4 md:px-6 py-4 border-b border-charcoal/5 flex flex-wrap gap-4 items-center justify-between min-w-0">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-widest text-charcoal/50">Order ID</p>
                <p className="font-mono text-[10px] md:text-sm font-medium text-charcoal truncate">{selectedAdminOrder.orderId}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-widest text-charcoal/50">Date</p>
                <p className="text-[10px] md:text-sm font-medium text-charcoal">{formatOrderDateIST(selectedAdminOrder.createdAt)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-widest text-charcoal/50">Amount</p>
                <p className="text-[10px] md:text-sm font-medium text-charcoal">₹{formatPrice(selectedAdminOrder.totalAmount)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-widest text-charcoal/50">Payment Mode</p>
                <p className="text-[10px] md:text-sm font-medium text-charcoal">{selectedAdminOrder.paymentMode}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-widest text-charcoal/50">Transaction ID</p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className={`text-[10px] md:text-sm font-mono font-medium truncate ${selectedAdminOrder.transactionId ? 'text-green-700' : 'text-orange-500'}`}>
                    {selectedAdminOrder.transactionId || 'Unpaid'}
                  </p>
                  {!selectedAdminOrder.transactionId && (
                    <span className="bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded text-[9px] font-bold">
                      UNPAID
                    </span>
                  )}
                  {selectedAdminOrder.manuallyVerified && (
                    <span className="bg-purple-100 text-purple-800 border border-purple-200 px-1.5 py-0.5 rounded text-[9px] font-semibold">
                      Manually verified
                    </span>
                  )}
                  {selectedAdminOrder.confirmedBy && (
                    <span className="bg-gray-100 text-gray-700 border border-gray-200 px-1.5 py-0.5 rounded text-[9px]">
                      {formatConfirmedBy(selectedAdminOrder.confirmedBy)}
                    </span>
                  )}
                </div>
              </div>
              {selectedAdminOrder.stockIssue && (
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-widest text-red-600 font-semibold">Inventory Alert</p>
                  <span className="inline-block bg-red-100 text-red-700 px-2 py-0.5 rounded text-[10px] md:text-xs font-semibold border border-red-200">
                    Stock Issue
                  </span>
                </div>
              )}
              <div className="flex flex-col gap-1 w-full md:w-auto min-w-0">
                <label className="text-[10px] uppercase tracking-widest text-charcoal/50">Status</label>
                <div 
                  className="relative z-50 min-w-[160px]"
                  tabIndex={0}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) {
                      setIsStatusDropdownOpen(false);
                    }
                  }}
                >
                  {(() => {
                    const allowedStatuses = getAllowedStatusTransitions(selectedAdminOrder);
                    const isTerminal = allowedStatuses.length === 0;

                    return (
                      <>
                        <button
                          type="button"
                          aria-expanded={isStatusDropdownOpen}
                          disabled={isTerminal}
                          onClick={() => {
                            if (!isTerminal) setIsStatusDropdownOpen(!isStatusDropdownOpen);
                          }}
                          className={`text-[10px] md:text-sm bg-white border ${isStatusDropdownOpen ? 'border-[#C4A47C]' : 'border-charcoal/20'} ${isTerminal ? 'opacity-80 cursor-default' : 'cursor-pointer'} rounded px-3 py-1.5 md:py-2.5 outline-none flex justify-between items-center transition-colors w-full text-left`}
                        >
                          <span className="text-charcoal font-medium">
                            {selectedAdminOrder.status}
                          </span>
                          {!isTerminal && (
                            <ChevronDown size={14} className={`text-charcoal/40 transition-transform ${isStatusDropdownOpen ? 'rotate-180' : ''}`} />
                          )}
                        </button>
                        
                        {isStatusDropdownOpen && !isTerminal && (
                          <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-charcoal/10 rounded-md shadow-lg overflow-hidden z-[100] animate-fade-in origin-top">
                            {allowedStatuses.map(status => (
                              <button
                                type="button"
                                key={status} 
                                onClick={async () => {
                                  setIsStatusDropdownOpen(false);
                                  if (status === 'Cancelled') {
                                    setCancelModalOpen(true);
                                    return;
                                  }
                                  if (status === 'Delivered Successfully') {
                                    setDeliverConfirmOpen(true);
                                    return;
                                  }
                                  await executeStatusTransition(status);
                                }}
                                className={`block w-full text-left px-3 md:px-4 py-2 text-[10px] md:text-sm transition-colors text-charcoal/80 hover:bg-cream/50 cursor-pointer ${
                                  status === 'Cancelled' ? 'text-red-600 hover:bg-red-50 font-medium' : ''
                                }`}
                              >
                                {status === 'Cancelled' ? 'Cancel Order' : `Advance to: ${status}`}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>

            <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8 min-w-0">
              {/* Customer Info */}
              <div className="min-w-0 overflow-hidden">
                <h4 className="font-serif text-charcoal mb-4 border-b border-charcoal/10 pb-2">Customer Details</h4>
                <div className="text-[10px] md:text-sm text-charcoal/80 space-y-2 overflow-x-auto">
                  <p><span className="font-medium">Name:</span> {selectedAdminOrder.customerInfo?.name}</p>
                  <p><span className="font-medium">Email:</span> {selectedAdminOrder.customerInfo?.email}</p>
                  <p><span className="font-medium">Phone:</span> {selectedAdminOrder.customerInfo?.phone}</p>
                  <p><span className="font-medium">Address:</span> {selectedAdminOrder.customerInfo?.address}</p>
                  <p><span className="font-medium">District:</span> {selectedAdminOrder.customerInfo?.district}</p>
                  <p><span className="font-medium">State:</span> {selectedAdminOrder.customerInfo?.state}</p>
                  <p><span className="font-medium">Pincode:</span> {selectedAdminOrder.customerInfo?.pincode}</p>
                </div>
              </div>

              {/* Items */}
              <div className="min-w-0 overflow-hidden">
                <h4 className="font-serif text-charcoal mb-4 border-b border-charcoal/10 pb-2">Order Items</h4>
                <div className="space-y-4 max-h-[300px] overflow-y-auto pr-2 overflow-x-auto">
                  {selectedAdminOrder.items?.map((item: any, i: number) => (
                    <div key={i} className="flex gap-4 min-w-0">
                      <img src={item.image} alt={item.name} className="w-12 h-12 md:w-16 md:h-16 object-cover rounded border border-charcoal/10 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10px] md:text-sm font-medium text-charcoal pr-2 truncate">{item.name}</p>
                        {item.size && (
                          <p className="text-[10px] md:text-xs text-[#C4A47C] font-semibold">Size: {item.size}</p>
                        )}
                        <p className="text-[10px] md:text-xs text-charcoal/60 truncate">
                          ID: {resolvedSkus[String(item.productId ?? item.id)] || item.productId || item.id}
                        </p>
                        <p className="text-[10px] md:text-xs text-charcoal/80 mt-1">Qty: {item.quantity} × {item.price}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Order Tracking Injection */}
            <div className="px-4 md:px-6 pb-6 min-w-0">
              <div className="bg-[#fcfbf9] p-4 md:p-6 rounded-lg border border-[#e0d5c1]/50 mt-2">
                <p className="font-medium text-[#C4A47C] mb-3 text-sm md:text-base">Order Tracking</p>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input 
                    key={selectedAdminOrder.id}
                    type="text" 
                    id="trackingInput"
                    placeholder="Enter Courier Tracking ID or Link" 
                    defaultValue={selectedAdminOrder.trackingId || ''}
                    className="flex-1 px-4 py-2 border border-[#e0d5c1] rounded focus:outline-none focus:border-[#C4A47C] text-sm"
                  />
                  <button 
                    onClick={async () => {
                      const val = (document.getElementById('trackingInput') as HTMLInputElement).value;
                      try {
                        await updateDoc(doc(db, 'orders', selectedAdminOrder.id), { trackingId: val });
                        const updatedOrder = { ...selectedAdminOrder, trackingId: val };
                        setAdminOrders(prev => prev.map(o => o.id === selectedAdminOrder.id ? updatedOrder : o));
                        setOlderOrders(prev => prev.map(o => o.id === selectedAdminOrder.id ? updatedOrder : o));
                        setSearchedOrders(prev => prev.map(o => o.id === selectedAdminOrder.id ? updatedOrder : o));
                        setSelectedAdminOrder(updatedOrder);
                        setSuccessPopup('Tracking ID saved successfully!');
                      } catch {
                        setGlobalError('Failed to save tracking ID');
                      }
                    }}
                    className="bg-[#C4A47C] text-white px-6 py-2 rounded text-sm hover:bg-[#b0926a] transition-colors whitespace-nowrap"
                  >
                    Save Tracking
                  </button>
                </div>
              </div>
            </div>

          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {displayedOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-charcoal/40 min-w-0">
              <PackageOpen size={48} className="mb-4 opacity-50" />
              <p>No orders found{statusFilter !== 'All Orders' ? ` for "${statusFilter}"` : ''}{searchQuery ? ` matching "${searchQuery}"` : ''}.</p>
            </div>
          ) : (
            displayedOrders.map((order: any) => (
              <button
                type="button"
                key={order.id} 
                onClick={() => setSelectedAdminOrder(order)}
                className="w-full text-left bg-white border border-charcoal/10 rounded-xl p-4 md:p-5 flex flex-col md:flex-row gap-4 items-start md:items-center cursor-pointer hover:shadow-md transition-all group min-w-0"
              >
                <div className="flex gap-4 flex-grow items-center min-w-0 w-full md:w-auto">
                  <div className="w-10 h-10 md:w-14 md:h-14 bg-[#FAF8F5] rounded-full flex items-center justify-center border border-charcoal/5 flex-shrink-0">
                    <PackageOpen className="text-charcoal/40 group-hover:text-[#C4A47C] transition-colors" size={20} />
                  </div>
                  <div className="flex flex-col justify-center min-w-0">
                    <h3 className="font-medium text-charcoal text-[12px] md:text-base leading-snug truncate">Order #{order.orderId}</h3>
                    <p className="text-charcoal/50 text-[10px] md:text-xs mt-1.5 truncate">{order.customerInfo?.name} • {order.items?.length || 0} items</p>
                  </div>
                </div>
                <div className="flex flex-row md:flex-col items-center md:items-end justify-between md:justify-center w-full md:w-[260px] flex-shrink-0 min-w-0">
                  <p className="font-semibold text-charcoal text-[12px] md:text-sm md:mb-2">₹{formatPrice(order.totalAmount)}</p>
                  <div className="text-right min-w-0">
                    <div className="flex flex-col items-end gap-1 text-[10px] md:text-xs font-medium">
                      {getAdminStatusBadge(order)}
                    </div>
                    <p className="text-[10px] text-charcoal/50 mt-1 block">
                      {formatOrderDateIST(order.createdAt)}
                    </p>
                  </div>
                </div>
              </button>
            ))
          )}
          {hasMoreOrders && !searchQuery.trim() && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={loadOlderOrders}
                disabled={loadingOlder}
                className="px-6 py-2.5 bg-white border border-charcoal/20 hover:border-[#C4A47C] text-charcoal rounded-lg text-xs md:text-sm font-medium transition-colors flex items-center gap-2 disabled:opacity-50 shadow-sm"
              >
                {loadingOlder && <Loader2 size={14} className="animate-spin text-[#C4A47C]" />}
                {loadingOlder ? 'Loading...' : 'Load older orders'}
              </button>
            </div>
          )}
        </div>
      )}
    
      {/* DELIVERED CONFIRMATION MODAL */}
      {deliverConfirmOpen && selectedAdminOrder && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl animate-scale-in">
            <h3 className="font-serif text-xl text-charcoal mb-2">Mark Order #{selectedAdminOrder.orderId} as Delivered?</h3>
            <p className="text-xs md:text-sm text-charcoal/70 mb-6">
              This can&apos;t be undone. Please confirm that this order has been delivered to the customer.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => setDeliverConfirmOpen(false)}
                className="px-4 py-2 rounded text-xs md:text-sm border border-charcoal/20 hover:bg-charcoal/5 transition-colors font-medium text-charcoal"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => executeStatusTransition('Delivered Successfully')}
                className="bg-[#C4A47C] hover:bg-[#A98C68] disabled:opacity-50 text-white px-5 py-2 rounded text-xs md:text-sm font-medium transition-colors flex items-center gap-2 shadow-sm"
              >
                {updatingStatus && <Loader2 size={14} className="animate-spin" />}
                Confirm Delivered
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CANCEL CONFIRMATION MODAL */}
      {cancelModalOpen && selectedAdminOrder && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl animate-scale-in">
            <h3 className="font-serif text-xl text-charcoal mb-2">Cancel Order #{selectedAdminOrder.orderId}</h3>
            <p className="text-xs md:text-sm text-charcoal/70 mb-4">
              Are you sure you want to cancel this order?
            </p>
            {selectedAdminOrder.transactionId && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs md:text-sm text-amber-900 mb-4 space-y-1">
                <p className="font-semibold">⚠️ Important Notice for Paid Order:</p>
                <p>Payment ID: <span className="font-mono font-bold">{selectedAdminOrder.transactionId}</span></p>
                <p>
                  {selectedAdminOrder.stockIssue
                    ? 'Oversold order: stock will NOT be auto-restored — check stock manually.'
                    : 'Stock will be restored.'}{' '}
                  A manual refund in the Razorpay dashboard must be completed manually.
                </p>
              </div>
            )}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelModalOpen(false)}
                className="px-4 py-2 rounded text-xs md:text-sm border border-charcoal/20 hover:bg-charcoal/5 transition-colors font-medium text-charcoal"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancelOrder}
                className="bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white px-5 py-2 rounded text-xs md:text-sm font-medium transition-colors flex items-center gap-2 shadow-sm"
              >
                {cancelling && <Loader2 size={14} className="animate-spin" />}
                Confirm Cancellation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REFUND NOTICE MODAL */}
      {refundNotice && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl animate-scale-in">
            <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center mx-auto mb-4 text-amber-600">
              <AlertCircle size={24} />
            </div>
            <h3 className="font-serif text-xl text-charcoal mb-2 text-center">Order Cancelled</h3>
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs md:text-sm text-amber-900 mb-5 space-y-2">
              {refundNotice.note && <p className="font-semibold">{refundNotice.note}</p>}
              {refundNotice.stockNote && (
                <p className="font-semibold text-red-800 bg-red-50 border border-red-200 rounded p-2">
                  ⚠️ {refundNotice.stockNote}
                </p>
              )}
              {refundNotice.skippedProductIds && refundNotice.skippedProductIds.length > 0 && (
                <p className="font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded p-2">
                  ⚠️ Stock not restored for deleted product(s): {refundNotice.skippedProductIds.join(', ')}
                </p>
              )}
              {refundNotice.paymentId && (
                <p className="font-mono text-xs bg-white/80 p-2 rounded border border-amber-200 select-all">
                  Payment ID: {refundNotice.paymentId}
                </p>
              )}
            </div>
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setRefundNotice(null)}
                className="btn-luxury btn-luxury-solid px-6 py-2 text-xs md:text-sm"
              >
                Acknowledged
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUCCESS POPUP MODAL */}
      {successPopup && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 animate-fade-in">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl animate-scale-in text-center">
            <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4 text-green-600">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
            </div>
            <h3 className="text-xl font-serif text-charcoal mb-2">Success</h3>
            <p className="text-[10px] md:text-sm text-charcoal/60 mb-6 leading-relaxed">
              {successPopup}
            </p>
            <button 
              onClick={() => setSuccessPopup(null)}
              className="w-full py-2 md:py-3 text-[10px] md:text-sm font-medium text-white bg-[#C4A47C] hover:bg-[#A98C68] rounded-xl transition-colors"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminManageOrders;
