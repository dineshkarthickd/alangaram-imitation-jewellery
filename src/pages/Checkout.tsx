import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { collection, addDoc, doc, serverTimestamp, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { ShoppingBag, AlertCircle, CheckCircle2, ChevronRight, ChevronDown, Loader2 } from 'lucide-react';
import confetti from 'canvas-confetti';
import { parsePrice } from '../utils/price';

declare global {
  interface Window {
    Razorpay?: any;
  }
}

const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar",
  "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli", "Daman and Diu", "Delhi", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka",
  "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
  "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal"
];

const STATE_OPTIONS = [...INDIAN_STATES, "Overseas (Outside India)"];

// NOTE: This copy of the shipping rule must match api/_lib/pricing.js
const SOUTH_INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Karnataka", 
  "Kerala", "Lakshadweep", "Puducherry", "Tamil Nadu", "Telangana"
];

const CONFIRMED_OR_LATER_STATUSES = [
  'Order Confirmed',
  'Shipping',
  'Ready to Deliver',
  'Delivered Successfully'
];

const readSessionJson = (key: string) => {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const normalizePhone = (raw: string): string => {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  return digits;
};

const Checkout = () => {
  const { cartItems, cartTotal, clearCart, updateItemPrice, isCloudSynced } = useCart();
  const { currentUser, loading: authLoading, signInWithGoogle } = useAuth();
  const navigate = useNavigate();

  const initialPending = readSessionJson('alangaram_verification_pending');
  const [loading, setLoading] = useState(false);
  const [paymentInProgress, setPaymentInProgress] = useState(false);
  const [verificationPending, setVerificationPending] = useState(
    Boolean(initialPending?.firebaseOrderId)
  );
  const [checkingPending, setCheckingPending] = useState(false);
  const [pendingFirebaseOrderId, setPendingFirebaseOrderId] = useState<string>(
    initialPending?.firebaseOrderId || ''
  );
  
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    pincode: '',
    state: '',
    district: ''
  });

  const [orderSuccess, setOrderSuccess] = useState(false);
  const [placedOrderId, setPlacedOrderId] = useState<string>(initialPending?.orderId || '');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [orderError, setOrderError] = useState<string | null>(null);
  const [isStateDropdownOpen, setIsStateDropdownOpen] = useState(false);

  // Derived Shipping Costs
  const isOverseas = formData.state === "Overseas (Outside India)";
  const isTamilNadu = formData.state === "Tamil Nadu";
  const shippingCost = isOverseas || isTamilNadu ? 0 : (formData.state && SOUTH_INDIAN_STATES.includes(formData.state) ? 60 : (formData.state ? 100 : 0));
  const finalAmountWithShipping = cartTotal + shippingCost;

  // Prefill email if logged in
  useEffect(() => {
    if (currentUser) {
      setFormData(prev => ({ ...prev, email: currentUser.email || '', name: currentUser.displayName || '' }));
    }
  }, [currentUser]);

  const fireSuccessConfetti = useCallback(() => {
    const duration = 3000;
    const end = Date.now() + duration;

    const frame = () => {
      confetti({
        particleCount: 5,
        angle: 60,
        spread: 55,
        origin: { x: 0 },
        colors: ['#C4A47C', '#D4AF37']
      });
      confetti({
        particleCount: 5,
        angle: 120,
        spread: 55,
        origin: { x: 1 },
        colors: ['#C4A47C', '#D4AF37']
      });

      if (Date.now() < end) {
        requestAnimationFrame(frame);
      }
    };
    frame();
  }, []);

  const checkPendingOrderStatus = useCallback(async () => {
    if (!currentUser) return;
    setCheckingPending(true);
    try {
      const verPending = readSessionJson('alangaram_verification_pending');
      if (verPending) {
        if (!verPending.firebaseOrderId || (verPending.uid && verPending.uid !== currentUser.uid)) {
          try { sessionStorage.removeItem('alangaram_verification_pending'); } catch {}
          setVerificationPending(false);
        } else {
          const snap = await getDoc(doc(db, 'orders', verPending.firebaseOrderId));
          if (!snap.exists() || snap.data().userId !== currentUser.uid) {
            try { sessionStorage.removeItem('alangaram_verification_pending'); } catch {}
            setVerificationPending(false);
          } else {
            const ord = snap.data();
            const resolvedOrderId = ord.orderId || verPending.orderId || '';
            if (ord.transactionId || CONFIRMED_OR_LATER_STATUSES.includes(ord.status)) {
              try {
                sessionStorage.removeItem('alangaram_verification_pending');
                sessionStorage.removeItem('alangaram_pending_order');
              } catch {}
              clearCart();
              setPlacedOrderId(resolvedOrderId);
              setVerificationPending(false);
              setOrderSuccess(true);
              fireSuccessConfetti();
              return;
            } else {
              setPlacedOrderId(resolvedOrderId);
              setPendingFirebaseOrderId(verPending.firebaseOrderId);
              setVerificationPending(true);
              return;
            }
          }
        }
      }

      const cachedPending = readSessionJson('alangaram_pending_order');
      if (cachedPending?.firebaseOrderId) {
        const snap = await getDoc(doc(db, 'orders', cachedPending.firebaseOrderId));
        if (!snap.exists() || snap.data().userId !== currentUser.uid) {
          try { sessionStorage.removeItem('alangaram_pending_order'); } catch {}
        } else {
          const ord = snap.data();
          if (ord.transactionId || CONFIRMED_OR_LATER_STATUSES.includes(ord.status)) {
            try {
              sessionStorage.removeItem('alangaram_pending_order');
              sessionStorage.removeItem('alangaram_verification_pending');
            } catch {}
            clearCart();
            setPlacedOrderId(ord.orderId || cachedPending.orderId || '');
            setVerificationPending(false);
            setOrderSuccess(true);
            fireSuccessConfetti();
          }
        }
      }
    } catch (err) {
      console.error('Failed checking pending order status:', err);
    } finally {
      setCheckingPending(false);
    }
  }, [currentUser, clearCart, fireSuccessConfetti]);

  useEffect(() => {
    checkPendingOrderStatus();
  }, [checkPendingOrderStatus]);

  // Redirect to cart if empty
  useEffect(() => {
    if (cartItems.length === 0 && !orderSuccess && !verificationPending) {
      navigate('/cart', { replace: true });
    }
  }, [cartItems, navigate, orderSuccess, verificationPending]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const value = e.target.name === 'pincode'
      ? e.target.value.replace(/\D/g, '').slice(0, 6)
      : e.target.value;
    setFormData({ ...formData, [e.target.name]: value });
    setFormErrors(prev => ({ ...prev, [e.target.name]: '' }));
    setOrderError(null);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setOrderError(null);
    setFormErrors({});
    
    // Validate fields
    const errors: Record<string, string> = {};
    if (!formData.name.trim()) errors.name = "Full Name is required";
    const cleanPhone = normalizePhone(formData.phone);
    if (!cleanPhone || !/^[6-9]\d{9}$/.test(cleanPhone)) {
      errors.phone = "Please enter a valid 10-digit phone number";
    }
    const cleanPincode = formData.pincode.replace(/\D/g, '');
    if (!cleanPincode || !/^[1-9]\d{5}$/.test(cleanPincode)) {
      errors.pincode = "Please enter a valid 6-digit Pincode";
    }
    if (!formData.state) errors.state = "Please select your State";
    if (!formData.district.trim()) errors.district = "Please enter your District";
    if (!formData.address.trim()) errors.address = "Complete Delivery Address is required";

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setLoading(true);

    // === BROWSER-SIDE AVAILABILITY & PRICE CHECK ===
    let verifiedSubtotal = 0;
    let stockError = null;

    try {
      if (cartItems.length === 0 || cartItems.length > 50) {
        setOrderError(cartItems.length > 50 ? 'Order cannot exceed 50 items.' : 'Your cart is empty.');
        setLoading(false);
        return;
      }

      // Group quantities per product doc ID before comparing with stock
      const groupedQtys = new Map<string, number>();
      for (const item of cartItems) {
        if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) {
          stockError = `Quantity for ${item.name || 'product'} must be between 1 and 20.`;
          break;
        }
        const rawDocId = (item as any).productId ?? item.id;
        const docId = String(rawDocId);
        groupedQtys.set(docId, (groupedQtys.get(docId) || 0) + item.quantity);
      }

      const productDocs = new Map<string, any>();
      if (!stockError) {
        for (const [docId, totalQty] of groupedQtys.entries()) {
          const productRef = doc(db, 'products', docId);
          const snap = await getDoc(productRef);
          
          if (!snap.exists()) {
            stockError = `A product in your cart no longer exists.`;
            break;
          }
          
          const productData = snap.data();
          if (productData.archived === true) {
            stockError = `${productData.name || 'Product'} is no longer available.`;
            break;
          }
          if (productData.stock < totalQty) {
            stockError = `Sorry, ${productData.name || 'product'} only has ${productData.stock} in stock. You requested ${totalQty} across selected items.`;
            break;
          }
          
          productDocs.set(docId, productData);
        }
      }

      if (!stockError) {
        for (const item of cartItems) {
          const docId = String((item as any).productId ?? item.id);
          const productData = productDocs.get(docId);
          const availableSizes = Array.isArray(productData?.sizes) ? productData.sizes : [];
          if (availableSizes.length > 0) {
            if (!item.size) {
              stockError = `Size selection is required for ${productData.name || item.name}.`;
              break;
            }
            if (!availableSizes.includes(item.size)) {
              stockError = `Size ${item.size} is no longer available for ${productData.name || item.name}.`;
              break;
            }
          }
        }
      }

      if (stockError) {
        setOrderError(stockError);
        setLoading(false);
        return;
      }

      let pricesChanged = false;
      for (const item of cartItems) {
        const docId = String((item as any).productId ?? item.id);
        const productData = productDocs.get(docId);
        const livePriceStr = String(productData.finalPrice || '');
        const livePrice = parsePrice(livePriceStr);
        const itemPrice = parsePrice(item.price);
        if (livePrice !== itemPrice) {
          pricesChanged = true;
          updateItemPrice(item.id, livePriceStr.startsWith('₹') ? livePriceStr : `₹ ${livePrice}`);
        }
        verifiedSubtotal += livePrice * item.quantity;
      }

      if (pricesChanged) {
        setOrderError("Prices were updated, please review your total");
        setLoading(false);
        return;
      }

      const isTamilNadu = formData.state === "Tamil Nadu";
      const verifiedShippingCost = isOverseas || isTamilNadu ? 0 : (formData.state && SOUTH_INDIAN_STATES.includes(formData.state) ? 60 : 100);
      const verifiedFinalAmount = verifiedSubtotal + verifiedShippingCost;

      if (verifiedFinalAmount !== finalAmountWithShipping) {
        setOrderError("Prices have been updated by the admin. Please refresh your cart.");
        setLoading(false);
        return;
      }

    } catch (err) {
      console.error("Verification error:", err);
      setOrderError("Failed to verify product availability. Please try again.");
      setLoading(false);
      return;
    }
    // === END VERIFICATION ===

    try {
      const itemsHash = cartItems
        .map(i => `${(i as any).productId ?? i.id}_${i.size || ''}_${i.quantity}`)
        .sort()
        .join('|');

      const normName = formData.name.trim().toLowerCase();
      const normPhone = cleanPhone;
      const normEmail = (formData.email || currentUser?.email || '').trim().toLowerCase();
      const normAddress = formData.address.trim().toLowerCase().replace(/\s+/g, ' ');
      const normDistrict = formData.district.trim().toLowerCase();
      const normState = formData.state.trim().toLowerCase();
      const normPincode = cleanPincode;

      const cartHash = `${itemsHash}__${normName}__${normPhone}__${normEmail}__${normAddress}__${normDistrict}__${normState}__${normPincode}`;

      let firebaseOrderId = '';
      let orderId = '';

      let cachedOrderStr: string | null = null;
      try {
        cachedOrderStr = sessionStorage.getItem('alangaram_pending_order');
      } catch {
        cachedOrderStr = null;
      }
      if (cachedOrderStr) {
        try {
          const cachedOrder = JSON.parse(cachedOrderStr);
          if (cachedOrder.hash === cartHash && cachedOrder.firebaseOrderId) {
            const existingDoc = await getDoc(doc(db, 'orders', cachedOrder.firebaseOrderId));
            if (existingDoc.exists()) {
              const existingData = existingDoc.data();
              const confirmableStatuses = ['Pending Payment', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout'];
              if (confirmableStatuses.includes(existingData.status) && existingData.userId === currentUser.uid) {
                firebaseOrderId = existingDoc.id;
                orderId = existingData.orderId;
              }
            }
          }
        } catch (err) {
          console.warn('Could not read cached pending order:', err);
        }
      }

      if (!firebaseOrderId) {
        const timestampPart = Date.now().toString(36).toUpperCase();
        const randomPart = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
        orderId = `ORD-${timestampPart}-${randomPart}`;

        const orderItems = cartItems.map((item: any) => {
          const cleanItem: Record<string, any> = {
            id: item.id,
            productId: item.productId ?? item.id,
            name: item.name,
            price: item.price,
            image: item.image,
            quantity: item.quantity
          };
          if (typeof item.size === 'string' && item.size.trim() !== '') {
            cleanItem.size = item.size.trim();
          }
          return cleanItem;
        });

        const docRef = await addDoc(collection(db, 'orders'), {
          orderId,
          userId: currentUser.uid,
          customerInfo: {
            ...formData,
            phone: cleanPhone,
            pincode: cleanPincode
          },
          items: orderItems,
          totalAmount: finalAmountWithShipping,
          shippingCost: shippingCost,
          status: 'Pending Payment',
          paymentMode: 'RAZORPAY',
          createdAt: serverTimestamp()
        });

        firebaseOrderId = docRef.id;
        try {
          sessionStorage.setItem('alangaram_pending_order', JSON.stringify({
            hash: cartHash,
            firebaseOrderId: docRef.id,
            orderId: orderId
          }));
        } catch {}
      }

      setPlacedOrderId(orderId);

      // 3. Trigger Razorpay Checkout
      try {
        const razorpayKey = import.meta.env.VITE_RAZORPAY_KEY_ID;
        if (!razorpayKey) {
          throw new Error("Razorpay Key ID is not configured (missing VITE_RAZORPAY_KEY_ID)");
        }

        // Load Razorpay Script dynamically only if not already loaded
        if (!window.Razorpay) {
          const res = await new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = 'https://checkout.razorpay.com/v1/checkout.js';
            script.onload = () => resolve(true);
            script.onerror = () => resolve(false);
            document.body.appendChild(script);
          });

          if (!res || !window.Razorpay) {
            throw new Error("Razorpay SDK failed to load. Are you online?");
          }
        }

        const parseJsonResponse = async (res: Response) => {
          const contentType = res.headers.get('content-type') || '';
          if (!contentType.includes('application/json')) {
            throw new Error('Server busy, please try again');
          }
          try {
            return await res.json();
          } catch {
            throw new Error('Server busy, please try again');
          }
        };

        // Create order session on backend with server-computed amount
        const idToken = await currentUser.getIdToken();
        const response = await fetch('/api/razorpay', {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken}`
          },
          body: JSON.stringify({
            firebase_order_id: firebaseOrderId
          })
        });

        const data = await parseJsonResponse(response);
        
        if ((response.ok || response.status === 409) && data.alreadyPaid) {
          fireSuccessConfetti();
          setPlacedOrderId(data.orderId || orderId);
          setOrderSuccess(true);
          clearCart();
          setLoading(false);
          setPaymentInProgress(false);
          try {
            sessionStorage.removeItem('alangaram_pending_order');
            sessionStorage.removeItem('alangaram_verification_pending');
          } catch {}
          return;
        }

        if (response.ok && data.id) {
          let paymentFailedOccurred = false;
          let paymentSuccessOccurred = false;
          let verificationPendingTriggered = false;

          const reportOrderEvent = async (fOrderId: string, event: 'payment_failed' | 'checkout_closed' | 'verification_failed', detail?: string) => {
            try {
              const token = await currentUser?.getIdToken();
              if (!token) return;
              await fetch('/api/order-event', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                  firebase_order_id: fOrderId,
                  event,
                  detail
                })
              });
            } catch (err) {
              console.error('Failed to report order event:', err);
            }
          };

          const markVerificationPending = (fOrderId: string, ordId: string, errorMsg: string) => {
            verificationPendingTriggered = true;
            reportOrderEvent(fOrderId, 'verification_failed', errorMsg);
            clearCart();
            try {
              sessionStorage.setItem('alangaram_verification_pending', JSON.stringify({
                firebaseOrderId: fOrderId,
                orderId: ordId,
                uid: currentUser.uid,
                ts: Date.now()
              }));
            } catch {}
            setPendingFirebaseOrderId(fOrderId);
            setPlacedOrderId(ordId);
            setVerificationPending(true);
          };

          const options = {
            key: razorpayKey,
            amount: data.amount,
            currency: data.currency,
            name: "Alangaram Jewellery",
            description: `Order ${orderId}`,
            image: "https://alangaramimitationjewellery.vercel.app/Mock-Images/invoice-logo.png",
            order_id: data.id,
            handler: async function (paymentResponse: any) {
              try {
                const freshToken = await currentUser.getIdToken();
                const verifyRes = await fetch('/api/verify-payment', {
                  method: 'POST',
                  headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${freshToken}`
                  },
                  body: JSON.stringify({
                    razorpay_order_id: paymentResponse.razorpay_order_id,
                    razorpay_payment_id: paymentResponse.razorpay_payment_id,
                    razorpay_signature: paymentResponse.razorpay_signature,
                    firebase_order_id: firebaseOrderId
                  })
                });
                
                const verifyData = await parseJsonResponse(verifyRes);
                
                if (verifyRes.status === 202 || verifyData.pending) {
                  markVerificationPending(firebaseOrderId, orderId, 'Payment authorized, awaiting capture');
                } else if (verifyRes.ok && verifyData.success) {
                  paymentSuccessOccurred = true;
                  try {
                    sessionStorage.removeItem('alangaram_pending_order');
                    sessionStorage.removeItem('alangaram_verification_pending');
                  } catch {}
                  clearCart();
                  setOrderSuccess(true);
                  fireSuccessConfetti();
                } else {
                  const errorMsg = verifyData.error || "Payment verification failed! Please contact support.";
                  markVerificationPending(firebaseOrderId, orderId, errorMsg);
                  console.error("Verification failed:", verifyData);
                }
              } catch (e: any) {
                console.error("Failed to verify payment:", e);
                const errorMsg = e?.message || "Network error during payment verification.";
                markVerificationPending(firebaseOrderId, orderId, errorMsg);
              } finally {
                setPaymentInProgress(false);
              }
            },
            prefill: {
              name: formData.name,
              email: formData.email,
              contact: cleanPhone
            },
            theme: {
              color: "#C4A47C"
            },
            config: {
              display: {
                blocks: {
                  upi_only: {
                    name: "Pay via UPI (Zero Fees)",
                    instruments: [
                      {
                        method: "upi"
                      }
                    ]
                  }
                },
                sequence: ["block.upi_only"],
                preferences: {
                  show_default_blocks: false
                }
              }
            },
            modal: {
              ondismiss: async function () {
                setPaymentInProgress(false);
                if (!paymentSuccessOccurred && !verificationPendingTriggered) {
                  reportOrderEvent(
                    firebaseOrderId,
                    'checkout_closed',
                    paymentFailedOccurred ? 'Payment failed in modal' : 'Customer dismissed checkout modal'
                  );
                }
              }
            }
          };

          const rzp1 = new window.Razorpay(options);
          rzp1.on('payment.failed', function (errResp: any) {
            setPaymentInProgress(false);
            paymentFailedOccurred = true;
            const description = errResp?.error?.description || errResp?.error?.reason || 'Payment failed';
            setOrderError(`Payment failed: ${description}. Please try again.`);
            reportOrderEvent(firebaseOrderId, 'payment_failed', description);
          });
          setPaymentInProgress(true);
          setLoading(false);
          rzp1.open();
        } else {
          const rawErr = data?.error?.description || (typeof data?.error === 'string' ? data.error : null) || data?.message;
          throw new Error(rawErr || 'Payment could not be started');
        }
      } catch (paymentError: any) {
        console.error("Payment Gateway Error:", paymentError);
        setOrderError(paymentError.message || "Could not connect to payment gateway. Please try again.");
      }

    } catch (error: any) {
      console.error("Order error:", error);
      if (error?.message?.includes("Missing or insufficient permissions")) {
        setOrderError("Firestore permissions error. Please contact the administrator.");
      } else {
        setOrderError("Something went wrong placing your order.");
      }
    } finally {
      setLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="pt-24 md:pt-32 pb-16 md:pb-24 min-h-[70vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 md:w-10 md:h-10 animate-spin text-[#C4A47C]" />
      </div>
    );
  }

  // MUST LOG IN FIRST
  if (!currentUser) {
    return (
      <div className="pt-24 md:pt-32 pb-16 md:pb-24 px-4 md:px-6 min-h-[70vh] flex flex-col items-center justify-center w-full max-w-[100vw] overflow-hidden min-w-0">
        <div className="w-12 h-12 md:w-16 md:h-16 bg-cream rounded-full flex items-center justify-center mb-4 md:mb-6">
          <AlertCircle size={24} className="md:w-[32px] md:h-[32px] text-[#C4A47C]" />
        </div>
        <h1 className="font-serif text-2xl md:text-4xl text-charcoal mb-3 md:mb-4 text-center">Login Required</h1>
        <p className="text-charcoal/60 mb-6 md:mb-8 text-center max-w-md text-[12px] md:text-base">You need to log in to securely place an order and track your shipments.</p>
        <button
          onClick={async () => {
            try {
              await signInWithGoogle();
            } catch (err: any) {
              if (err?.code !== 'auth/popup-closed-by-user') {
                console.error('Sign in failed:', err);
              }
            }
          }}
          className="btn-luxury px-6 md:px-8 py-2 md:py-3 text-[10px] md:text-sm"
        >
          Sign In with Google
        </button>
      </div>
    );
  }

  // SUCCESS POPUP
  if (orderSuccess) {
    return (
      <div className="pt-24 md:pt-32 pb-16 md:pb-24 px-4 md:px-6 min-h-[70vh] flex flex-col items-center justify-center w-full max-w-[100vw] overflow-hidden min-w-0">
        <div className="w-16 h-16 md:w-20 md:h-20 bg-green-50 rounded-full flex items-center justify-center mb-4 md:mb-6 shadow-sm border border-green-100 animate-bounce">
          <CheckCircle2 size={32} className="md:w-[40px] md:h-[40px] text-green-600" />
        </div>
        <h1 className="font-serif text-2xl md:text-4xl text-charcoal mb-2 text-center">Order Confirmed!</h1>
        <p className="text-charcoal/60 mb-4 md:mb-6 text-center text-[12px] md:text-base">Thank you for your purchase. Your masterpiece is on its way.</p>
        <div className="bg-cream/50 px-4 py-2 md:px-6 md:py-3 rounded-md border border-charcoal/5 mb-6 md:mb-8">
          <p className="font-mono text-[10px] md:text-sm tracking-wider text-charcoal/70">Order ID: {placedOrderId}</p>
        </div>
        <button onClick={() => navigate('/my-orders')} className="btn-luxury px-6 md:px-8 py-2 md:py-3 text-[10px] md:text-sm">
          Track My Order
        </button>
      </div>
    );
  }

  // PENDING CONFIRMATION POPUP (e.g. verification failed or timeout after payment)
  if (verificationPending) {
    const waText = placedOrderId
      ? `Hi Alangaram! My payment was deducted for Order ID ${placedOrderId}, and verification is still pending. Please check.`
      : 'Hi Alangaram! My payment was deducted and order verification is still pending. Please check.';
    return (
      <div className="pt-24 md:pt-32 pb-16 md:pb-24 px-4 md:px-6 min-h-[70vh] flex flex-col items-center justify-center w-full max-w-[100vw] overflow-hidden min-w-0">
        <div className="w-16 h-16 md:w-20 md:h-20 bg-amber-50 rounded-full flex items-center justify-center mb-4 md:mb-6 shadow-sm border border-amber-100">
          <Loader2 size={32} className="md:w-[40px] md:h-[40px] text-amber-600 animate-spin" />
        </div>
        <h1 className="font-serif text-2xl md:text-4xl text-charcoal mb-2 text-center">Confirmation in Progress</h1>
        <p className="text-charcoal/70 mb-4 md:mb-6 text-center max-w-md text-[12px] md:text-base leading-relaxed">
          Payment received, confirmation is in progress.
          {placedOrderId ? (
            <> Your order ID is <span className="font-semibold text-charcoal font-mono">{placedOrderId}</span>.</>
          ) : null}{' '}
          Please don&apos;t pay again; we&apos;ll confirm shortly.
        </p>
        {placedOrderId && (
          <div className="bg-cream/50 px-4 py-2 md:px-6 md:py-3 rounded-md border border-charcoal/5 mb-6 md:mb-8">
            <p className="font-mono text-[10px] md:text-sm tracking-wider text-charcoal/70">Order ID: {placedOrderId}</p>
          </div>
        )}
        <div className="flex flex-col sm:flex-row flex-wrap justify-center gap-3">
          {pendingFirebaseOrderId && (
            <button
              type="button"
              onClick={checkPendingOrderStatus}
              disabled={checkingPending}
              className="btn-luxury btn-luxury-solid px-6 md:px-8 py-2.5 md:py-3 text-[11px] md:text-sm flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {checkingPending && <Loader2 size={14} className="animate-spin" />}
              Check again
            </button>
          )}
          <a
            href={`https://wa.me/916374292001?text=${encodeURIComponent(waText)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-6 md:px-8 py-2.5 md:py-3 text-[11px] md:text-sm bg-[#25D366] text-white hover:bg-[#128C7E] rounded-full font-medium transition-colors text-center"
          >
            Contact us on WhatsApp
          </a>
          <button
            type="button"
            onClick={() => navigate('/my-orders')}
            className="btn-luxury px-6 md:px-8 py-2.5 md:py-3 text-[11px] md:text-sm"
          >
            View My Orders
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-24 md:pt-32 pb-16 md:pb-24 px-4 md:px-12 w-full max-w-[100vw] md:max-w-[1200px] mx-auto min-w-0 overflow-x-hidden animate-fade-in">
      
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-[10px] md:text-xs uppercase tracking-widest text-charcoal/40 mb-8 md:mb-12">
        <button onClick={() => navigate('/cart')} className="hover:text-charcoal transition-colors">Cart</button>
        <ChevronRight size={10} className="md:w-[12px] md:h-[12px]" />
        <span className="text-charcoal font-medium">Checkout</span>
      </div>

      <h1 className="font-serif text-2xl md:text-4xl text-charcoal mb-8 md:mb-12">Secure Checkout</h1>

      <div className="flex flex-col md:flex-row gap-6 md:gap-12 w-full min-w-0">
        
        {/* LEFT COL: FORM */}
        <div className="flex-[3] w-full min-w-0 bg-white/40 p-4 md:p-8 rounded-xl md:rounded-2xl border border-charcoal/5 shadow-sm backdrop-blur-sm h-fit">
          <h2 className="font-serif text-lg md:text-xl text-charcoal mb-4 md:mb-8 border-b border-charcoal/10 pb-3 md:pb-4">Shipping Information</h2>
          
          <form id="checkout-form" onSubmit={handlePlaceOrder} className="space-y-4 md:space-y-6" noValidate>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
              <div>
                <label htmlFor="co-name" className="block text-[10px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">Full Name *</label>
                <input type="text" id="co-name" aria-invalid={Boolean(formErrors.name)} name="name" value={formData.name} onChange={handleChange} className={`w-full bg-white/50 border ${formErrors.name ? 'border-red-500' : 'border-charcoal/10'} px-3 md:px-4 py-2 md:py-3 rounded-md outline-none focus:border-[#C4A47C] transition-colors text-[12px] md:text-base`} />
                {formErrors.name && <p className="text-red-500 text-[10px] md:text-[11px] mt-1.5 font-medium">{formErrors.name}</p>}
              </div>
              <div>
                <label htmlFor="co-email" className="block text-[10px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">Email Address *</label>
                <input type="email" id="co-email" aria-invalid={Boolean(formErrors.email)} name="email" value={formData.email} onChange={handleChange} readOnly className="w-full bg-charcoal/5 border border-charcoal/10 px-3 md:px-4 py-2 md:py-3 rounded-md outline-none text-charcoal/60 cursor-not-allowed text-[12px] md:text-base" />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
              <div>
                <label htmlFor="co-phone" className="block text-[10px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">Phone Number *</label>
                <input type="tel" id="co-phone" aria-invalid={Boolean(formErrors.phone)} name="phone" inputMode="numeric" value={formData.phone} onChange={handleChange} placeholder="+91 99999 99999" className={`w-full bg-white/50 border ${formErrors.phone ? 'border-red-500' : 'border-charcoal/10'} px-3 md:px-4 py-2 md:py-3 rounded-md outline-none focus:border-[#C4A47C] transition-colors text-[12px] md:text-base`} />
                {formErrors.phone && <p className="text-red-500 text-[10px] md:text-[11px] mt-1.5 font-medium">{formErrors.phone}</p>}
              </div>
              <div>
                <label htmlFor="co-pincode" className="block text-[10px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">Pincode *</label>
                <input type="text" id="co-pincode" aria-invalid={Boolean(formErrors.pincode)} name="pincode" inputMode="numeric" value={formData.pincode} onChange={handleChange} placeholder="600001" maxLength={6} className={`w-full bg-white/50 border ${formErrors.pincode ? 'border-red-500' : 'border-charcoal/10'} px-3 md:px-4 py-2 md:py-3 rounded-md outline-none focus:border-[#C4A47C] transition-colors text-[12px] md:text-base`} />
                {formErrors.pincode && <p className="text-red-500 text-[10px] md:text-[11px] mt-1.5 font-medium">{formErrors.pincode}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
              <div>
                <label className="block text-[10px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">State *</label>
                <div 
                  tabIndex={-1}
                  className="relative z-50"
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) {
                      setIsStateDropdownOpen(false);
                    }
                  }}
                >
                  <button aria-label="State" aria-haspopup="listbox" 
                    type="button"
                    aria-expanded={isStateDropdownOpen}
                    onClick={() => setIsStateDropdownOpen(!isStateDropdownOpen)}
                    className={`w-full text-left bg-white/50 border ${formErrors.state ? 'border-red-500' : 'border-charcoal/10'} px-3 md:px-4 py-2 md:py-3 rounded-md outline-none cursor-pointer flex justify-between items-center transition-colors text-[12px] md:text-base ${isStateDropdownOpen ? 'border-[#C4A47C]' : ''}`}
                  >
                    <span className={formData.state ? 'text-charcoal' : 'text-charcoal/50'}>
                      {formData.state || "Select State"}
                    </span>
                    <ChevronDown size={14} className={`md:w-[16px] md:h-[16px] text-charcoal/40 transition-transform ${isStateDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                  
                  {isStateDropdownOpen && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-charcoal/10 rounded-md shadow-lg max-h-60 overflow-y-auto custom-scrollbar z-[100] animate-fade-in origin-top">
                      {STATE_OPTIONS.map(s => (
                        <button 
                          type="button"
                          key={s} 
                          onClick={() => {
                            setFormData({...formData, state: s});
                            if (formErrors.state) setFormErrors(prev => ({...prev, state: ''}));
                            setIsStateDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 md:px-4 py-2 text-[12px] md:text-base cursor-pointer transition-colors ${formData.state === s ? 'bg-cream font-medium text-[#C4A47C]' : 'text-charcoal/80 hover:bg-cream/50'}`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {formErrors.state && <p className="text-red-500 text-[10px] md:text-[11px] mt-1.5 font-medium">{formErrors.state}</p>}
              </div>
              <div>
                <label htmlFor="co-district" className="block text-[10px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">District *</label>
                <input type="text" id="co-district" aria-invalid={Boolean(formErrors.district)} name="district" value={formData.district} onChange={handleChange} placeholder="e.g., Chennai" className={`w-full bg-white/50 border ${formErrors.district ? 'border-red-500' : 'border-charcoal/10'} px-3 md:px-4 py-2 md:py-3 rounded-md outline-none focus:border-[#C4A47C] transition-colors text-[12px] md:text-base`} />
                {formErrors.district && <p className="text-red-500 text-[10px] md:text-[11px] mt-1.5 font-medium">{formErrors.district}</p>}
              </div>
            </div>

            <div>
              <label htmlFor="co-address" className="block text-[10px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">Complete Delivery Address *</label>
              <textarea id="co-address" aria-invalid={Boolean(formErrors.address)} name="address" value={formData.address} onChange={handleChange} placeholder="Door Number, Street, Area" rows={3} className={`w-full bg-white/50 border ${formErrors.address ? 'border-red-500' : 'border-charcoal/10'} px-3 md:px-4 py-2 md:py-3 rounded-md outline-none focus:border-[#C4A47C] transition-colors resize-none text-[12px] md:text-base`}></textarea>
              {formErrors.address && <p className="text-red-500 text-[10px] md:text-[11px] mt-1.5 font-medium">{formErrors.address}</p>}
            </div>
          </form>
        </div>

        {/* RIGHT COL: SUMMARY & PAYMENT */}
        <div className="flex-[2] w-full min-w-0 bg-[#FAF8F5] p-4 md:p-8 rounded-xl md:rounded-2xl border border-charcoal/5 shadow-sm h-fit">
          <h2 className="font-serif text-lg md:text-xl text-charcoal mb-4 md:mb-8 border-b border-charcoal/10 pb-3 md:pb-4">Order Summary</h2>
          
          <div className="space-y-3 md:space-y-4 mb-6 md:mb-8 max-h-[250px] md:max-h-[300px] overflow-y-auto pr-2 custom-scrollbar min-w-0">
            {cartItems.map((item, idx) => (
              <div key={idx} className="flex gap-3 md:gap-4 min-w-0">
                <div className="w-12 h-12 md:w-16 md:h-16 bg-white rounded-md overflow-hidden flex-shrink-0 border border-charcoal/5">
                  <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                </div>
                <div className="flex-grow min-w-0">
                  <p className="font-medium text-charcoal text-[11px] md:text-sm leading-snug truncate">{item.name}</p>
                  {item.size && (
                    <p className="text-[10px] md:text-xs text-[#C4A47C] font-semibold">Size: {item.size}</p>
                  )}
                  <p className="text-charcoal/50 text-[10px] md:text-xs mt-0.5 md:mt-1">
                    ₹{parsePrice(item.price).toLocaleString('en-IN')} × {item.quantity}
                  </p>
                </div>
                <p className="font-medium text-charcoal text-[11px] md:text-sm whitespace-nowrap">₹ {(parsePrice(item.price) * item.quantity).toLocaleString('en-IN')}</p>
              </div>
            ))}
          </div>

          <div className="border-t border-charcoal/10 pt-4 md:pt-6 space-y-3 md:space-y-4 mb-6 md:mb-8">
            <div className="flex justify-between text-charcoal/60 text-[11px] md:text-sm">
              <span>Subtotal</span>
              <span>₹ {cartTotal.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex justify-between text-charcoal/60 text-[11px] md:text-sm">
              <span>Shipping</span>
              {isOverseas ? (
                <span className="text-charcoal/80 font-medium">WhatsApp Required</span>
              ) : (
                <span className={shippingCost === 0 ? "text-green-600 font-medium" : "text-charcoal/80 font-medium"}>
                  {formData.state ? (shippingCost === 0 ? "FREE" : `₹ ${shippingCost.toLocaleString('en-IN')}`) : "Select State"}
                </span>
              )}
            </div>
            <div className="flex justify-between text-lg md:text-xl font-serif text-charcoal pt-3 md:pt-4 border-t border-charcoal/5">
              <span>Total</span>
              <span>₹ {finalAmountWithShipping.toLocaleString('en-IN')}</span>
            </div>
          </div>

          <div className="bg-white p-3 md:p-4 rounded-lg border border-charcoal/10 mb-6 md:mb-8">
            <div className="flex items-center justify-between mb-1.5 md:mb-2">
              <span className="font-medium text-charcoal flex items-center gap-2 text-[12px] md:text-base">
                <div className="w-1.5 h-1.5 md:w-2 md:h-2 rounded-full bg-green-500"></div>
                UPI (GPay, PhonePe, Paytm, any UPI app)
              </span>
            </div>
            <p className="text-[10px] md:text-xs text-charcoal/50 leading-relaxed">Direct, secure payment via Google Pay, PhonePe, or Paytm.</p>
          </div>

          {/* ERROR DISPLAY */}
          {orderError && (
            <div className="mb-4 md:mb-6 p-3 md:p-4 bg-red-50 border border-red-200 rounded-lg flex gap-2 md:gap-3 text-red-700 animate-fade-in shadow-sm w-full min-w-0">
              <AlertCircle size={16} className="md:w-[20px] md:h-[20px] flex-shrink-0 mt-0.5" />
              <p className="text-[10px] md:text-sm font-medium leading-relaxed">{orderError}</p>
            </div>
          )}

          {isOverseas ? (
            <div className="flex flex-col gap-4">
              <p className="text-[11px] md:text-sm text-charcoal/80 text-center bg-[#C4A47C]/10 p-3 rounded-lg border border-[#C4A47C]/20 leading-relaxed">
                International orders require manual shipping calculation. Please contact us on WhatsApp to complete your order.
              </p>
              <a 
                href={`https://wa.me/916374292001?text=${encodeURIComponent(
                  `Hi Alangaram! I am interested in placing an international order.\n\nItems:\n${cartItems
                    .map(item => {
                      const unit = parsePrice(item.price);
                      if (!unit) {
                        return `• ${item.name}${item.size ? ` (Size: ${item.size})` : ''} — ${item.price} x ${item.quantity}`;
                      }
                      const lineTotal = unit * item.quantity;
                      return `• ${item.name}${item.size ? ` (Size: ${item.size})` : ''} — ₹${unit.toLocaleString('en-IN', { maximumFractionDigits: 2 })} x ${item.quantity} = ₹${lineTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
                    })
                    .join('\n')}\n\nCart Total: ₹${cartTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
                )}`}
                target="_blank" rel="noopener noreferrer"
                className="btn-luxury w-full py-3 md:py-4 flex items-center justify-center gap-2 md:gap-3 text-[13px] md:text-lg bg-[#25D366] border-[#25D366] text-white hover:bg-[#128C7E] hover:text-white rounded-md"
              >
                Contact on WhatsApp
              </a>
            </div>
          ) : (
            <>
              <button 
                type="submit"
                form="checkout-form"
                disabled={loading || paymentInProgress || !isCloudSynced}
                className="btn-luxury btn-luxury-solid w-full py-3 md:py-4 flex items-center justify-center gap-2 md:gap-3 text-[13px] md:text-lg disabled:opacity-50"
              >
                {loading || paymentInProgress ? <Loader2 size={16} className="md:w-[20px] md:h-[20px] animate-spin" /> : <><ShoppingBag size={16} className="md:w-[20px] md:h-[20px]" /> Pay ₹ {finalAmountWithShipping.toLocaleString('en-IN')}</>}
              </button>
              
              <p className="text-center text-[9px] md:text-[10px] text-charcoal/40 mt-3 md:mt-4 uppercase tracking-widest">100% Secure Checkout</p>
            </>
          )}
        </div>

      </div>
    </div>
  );
};

export default Checkout;
