import { useEffect, useState, useMemo, useCallback } from 'react';
import { collection, query, where, getDocs, limit, doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { Package, ChevronRight, Loader2, Clock, CheckCircle2, Truck, XCircle, ArrowLeft, Copy, Star, ChevronDown, Check, X, UserCircle } from 'lucide-react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { parsePrice, formatPrice } from '../utils/price';
import { hasUserReviewedProduct } from '../utils/reviews';

const getOrderAgeMs = (order: any): number => {
  const now = Date.now();
  if (order?.createdAt?.toMillis) {
    return now - order.createdAt.toMillis();
  }
  if (typeof order?.createdAt?.toDate === 'function') {
    return now - order.createdAt.toDate().getTime();
  }
  if (order?.createdAt?.seconds) {
    return now - order.createdAt.seconds * 1000;
  }
  if (order?.createdAt) {
    const t = new Date(order.createdAt).getTime();
    if (!isNaN(t)) return now - t;
  }
  return 0;
};

export const isPaymentNotCompleted = (order: any): boolean => {
  if (!order) return false;
  const isUnpaid = !order.transactionId;
  const isPendingOrFailed = ['Pending Payment', 'Payment Cancelled', 'Payment Failed'].includes(order.status);
  if (!isUnpaid || !isPendingOrFailed) return false;
  return getOrderAgeMs(order) > 30 * 60 * 1000;
};

export const isExpiredUnpaidOrder = (order: any): boolean => {
  if (!isPaymentNotCompleted(order)) return false;
  return getOrderAgeMs(order) > 7 * 24 * 60 * 60 * 1000;
};

const getPaidDateStr = (order: any): string => {
  if (order?.paidAt) {
    const d = order.paidAt.toDate ? order.paidAt.toDate() : new Date(order.paidAt);
    if (!isNaN(d.getTime())) return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  const d = order?.createdAt?.toDate ? order.createdAt.toDate() : new Date(order?.createdAt);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const MyOrders = () => {
  const { currentUser } = useAuth();
  const { addToCart } = useCart();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const orderQueryParam = searchParams.get('order');
  const [orders, setOrders] = useState<any[]>([]);
  const [recommendedProducts, setRecommendedProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [copied, setCopied] = useState(false);

  // Accordion & Review states
  const [showDelivery, setShowDelivery] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewHover, setReviewHover] = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const [checkingReview, setCheckingReview] = useState(false);

  useEffect(() => {
    if (!currentUser) {
      navigate('/');
      return;
    }

    const fetchOrders = async () => {
      try {
        const q = query(
          collection(db, 'orders'),
          where('userId', '==', currentUser.uid)
        );
        const snap = await getDocs(q);
        const fetchedOrders = snap.docs
          .map(doc => ({ id: doc.id, ...doc.data() } as any))
          .filter((order: any) => {
            if (isExpiredUnpaidOrder(order)) return false;
            if (order.status === 'Pending Payment') {
              const hasAttempts = (Array.isArray(order.razorpayOrderIds) && order.razorpayOrderIds.length > 0) || Boolean(order.razorpayOrderId);
              return hasAttempts;
            }
            return true;
          });
        
        fetchedOrders.sort((a: any, b: any) => {
          const aTime = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
          const bTime = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
          return bTime - aTime;
        });
        
        setOrders(fetchedOrders);
      } catch (error) {
        console.error("Error fetching orders:", error);
      } finally {
        setLoading(false);
      }
    };

    const fetchRecommendations = async () => {
      try {
        const q = query(collection(db, 'products'), limit(8));
        const snap = await getDocs(q);
        setRecommendedProducts(
          snap.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .filter((p: any) => !p.archived)
            .slice(0, 4)
        );
      } catch (err) {
        console.error("Error fetching recommendations", err);
      }
    };

    fetchOrders();
    fetchRecommendations();
  }, [currentUser, navigate]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'Order Confirmed': return <CheckCircle2 size={14} className="text-green-600" />;
      case 'Shipping': return <Package size={14} className="text-orange-500" />;
      case 'Ready to Deliver': return <Truck size={14} className="text-blue-500" />;
      case 'Delivered Successfully': return <CheckCircle2 size={14} className="text-green-600" />;
      case 'Payment Failed':
      case 'Payment Cancelled':
      case 'Payment Timeout':
      case 'Cancelled': return <XCircle size={14} className="text-red-500" />;
      case 'Pending Payment': return <Clock size={14} className="text-amber-500" />;
      default: return <Clock size={14} className="text-charcoal/50" />;
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const loadReviewStatus = useCallback(async (item: any) => {
    setShowDelivery(true);
    setShowPrice(true);
    setReviewSubmitted(false);
    setReviewText('');
    setReviewRating(5);
    setAlreadyReviewed(false);

    if (currentUser && item?.orderStatus === 'Delivered Successfully') {
      const prodId = String(item.productId || item.id);
      setCheckingReview(true);
      try {
        const reviewed = await hasUserReviewedProduct(prodId, currentUser.uid);
        if (reviewed) {
          setAlreadyReviewed(true);
        }
      } catch (err) {
        console.error('Failed to check existing review:', err);
      } finally {
        setCheckingReview(false);
      }
    }
  }, [currentUser]);

  const handleOpenDetails = (item: any) => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setSearchParams({ order: item.uniqueKey });
    setSelectedItem(item);
    loadReviewStatus(item);
  };

  // Flatten orders into a list of items for the minimal view
  const allOrderItems = useMemo(
    () =>
      orders.flatMap(order =>
        order.items?.map((item: any, index: number) => {
          const orderDateObj = order.createdAt?.toDate ? order.createdAt.toDate() : new Date();
          return {
            ...item,
            uniqueKey: `${order.id}-${index}`,
            orderId: order.orderId,
            orderDateStr: orderDateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
            fullDateStr: orderDateObj.toLocaleDateString(),
            orderStatus: order.status || 'Order Confirmed',
            customerInfo: order.customerInfo,
            originalOrder: order
          };
        }) || []
      ),
    [orders]
  );

  // Sync selectedItem with ?order= query parameter so browser Back returns to list
  useEffect(() => {
    if (!orderQueryParam) {
      setSelectedItem(null);
      return;
    }
    if (allOrderItems.length > 0) {
      const matched = allOrderItems.find(
        (item: any) =>
          item.uniqueKey === orderQueryParam ||
          item.orderId === orderQueryParam ||
          item.originalOrder?.id === orderQueryParam
      );
      if (matched) {
        setSelectedItem((prev: any) => {
          if (prev?.uniqueKey === matched.uniqueKey) return prev;
          loadReviewStatus(matched);
          return matched;
        });
      }
    }
  }, [orderQueryParam, allOrderItems, loadReviewStatus]);

  const handleSubmitReview = async () => {
    if (!currentUser || !selectedItem || !reviewText.trim()) return;
    setSubmittingReview(true);
    try {
      const prodId = String(selectedItem.productId || selectedItem.id);
      await setDoc(doc(db, 'products', prodId, 'reviews', currentUser.uid), {
        userId: currentUser.uid,
        userName: currentUser.displayName || 'Anonymous User',
        userImage: currentUser.photoURL || null,
        rating: reviewRating,
        comment: reviewText.trim(),
        createdAt: serverTimestamp()
      });
      setReviewSubmitted(true);
      setAlreadyReviewed(true);
    } catch (error) {
      console.error("Error submitting review:", error);
      alert("Failed to submit review.");
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) {
    return (
      <div className="pt-32 pb-24 min-h-[70vh] flex justify-center items-center">
        <Loader2 className="w-10 h-10 animate-spin text-[#C4A47C]" />
      </div>
    );
  }

  // === DETAIL VIEW ===
  if (selectedItem) {
    return (
      <div key="detail-view" className="pt-24 md:pt-35 pb-16 md:pb-24 px-4 md:px-12 w-full max-w-[100vw] md:max-w-[1000px] mx-auto animate-page-fade min-h-[70vh] min-w-0 overflow-x-hidden">
        {/* Header */}
        <div className="flex items-center justify-between mb-6 md:mb-8">
          <button onClick={() => setSearchParams({})} className="flex items-center gap-2 md:gap-3 text-charcoal font-medium hover:opacity-70 transition-opacity text-base md:text-lg">
            <ArrowLeft size={20} className="md:w-[24px] md:h-[24px]" /> Order Details
          </button>
        </div>

        <div className="flex flex-col md:grid md:grid-cols-5 gap-6 md:gap-12 items-start w-full min-w-0">
          {/* LEFT SIDE: Order Details (Span 3) */}
          <div className="md:col-span-3 flex flex-col w-full min-w-0">
            {/* Product Info */}
            <div className="flex gap-3 md:gap-4 mb-6 md:mb-8 min-w-0">
              <div className="w-16 h-16 md:w-20 md:h-20 bg-cream rounded-md overflow-hidden flex-shrink-0 border border-charcoal/10">
                <img src={selectedItem.image} alt={selectedItem.name} className="w-full h-full object-cover" />
              </div>
              <div className="pt-1 min-w-0">
                <h3 className="font-medium text-charcoal text-[13px] md:text-base leading-snug truncate">{selectedItem.name}</h3>
                {selectedItem.size && (
                  <p className="text-[11px] md:text-xs text-[#C4A47C] font-semibold mt-0.5">Size: {selectedItem.size}</p>
                )}
                <p className="text-charcoal/50 text-[11px] md:text-xs mt-1 md:mt-1.5">Qty: {selectedItem.quantity}</p>
              </div>
            </div>

            {/* Order ID */}
            <div className="mb-3 md:mb-4 flex items-center gap-2 text-[11px] md:text-sm text-charcoal/60">
              <span>Order #{selectedItem.orderId}</span>
              <button onClick={() => handleCopy(selectedItem.orderId)} className="hover:text-charcoal transition-colors relative">
                <Copy size={12} className="md:w-[14px] md:h-[14px]" />
                {copied && <span className="absolute -top-6 left-1/2 -translate-x-1/2 bg-charcoal text-white text-[11px] px-1.5 py-0.5 md:px-2 md:py-1 rounded">Copied!</span>}
              </button>
            </div>
              {/* Status Timeline */}
              <div className="border border-charcoal/10 rounded-lg md:rounded-xl p-4 md:p-6 mb-6 md:mb-8 bg-white shadow-sm w-full min-w-0">
                {isPaymentNotCompleted(selectedItem.originalOrder) ? (
                  <div className="flex items-center gap-3 text-gray-700 bg-gray-100 p-4 rounded-lg border border-gray-200">
                    <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center">
                      <Clock size={16} className="text-gray-500" />
                    </div>
                    <div>
                      <p className="font-bold text-sm md:text-base">Payment not completed</p>
                      <p className="text-xs md:text-sm text-gray-600">Payment was not completed within the allotted time.</p>
                    </div>
                  </div>
                ) : ['Cancelled', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout'].includes(selectedItem.orderStatus) ? (
                  <div className="flex items-center gap-3 text-red-600 bg-red-50 p-4 rounded-lg border border-red-200">
                    <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center">
                      <X size={16} />
                    </div>
                    <div>
                      <p className="font-bold text-sm md:text-base">{selectedItem.orderStatus}</p>
                      <p className="text-xs md:text-sm text-red-600/70">{selectedItem.orderDateStr}</p>
                    </div>
                  </div>
                ) : selectedItem.orderStatus === 'Pending Payment' ? (
                  <div className="flex items-center gap-3 text-amber-700 bg-amber-50 p-4 rounded-lg border border-amber-200">
                    <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center">
                      <Clock size={16} className="text-amber-600" />
                    </div>
                    <div>
                      <p className="font-bold text-sm md:text-base">Payment being confirmed</p>
                      <p className="text-xs md:text-sm text-amber-700/70">We are verifying your transaction. Status will update shortly.</p>
                    </div>
                  </div>
                ) : (
                  <div className="w-full">
                    {/* Timeline */}
                    <div className="w-full py-4 mb-2">
                      <div className="flex items-start justify-between relative">
                        {/* Connector Lines */}
                        <div className="absolute left-[12.5%] right-[12.5%] top-[11px] md:top-[15px] h-[2px] bg-gray-200 z-0">
                          <div
                            className="h-full bg-green-600 transition-all duration-500 ease-in-out"
                            style={{ width: `${Math.max(0, (['Order Confirmed', 'Shipping', 'Ready to Deliver', 'Delivered Successfully'].indexOf(selectedItem.orderStatus) / 3)) * 100}%` }}
                          />
                        </div>
                        
                        {/* Steps */}
                        {['Confirmed', 'Shipping', 'Out for Delivery', 'Delivered'].map((step, index) => {
                          const statusOrder = ['Order Confirmed', 'Shipping', 'Ready to Deliver', 'Delivered Successfully'];
                          const currentStatusIndex = statusOrder.indexOf(selectedItem.orderStatus);
                          const isCompleted = currentStatusIndex >= index;
                          const isCurrent = currentStatusIndex === index;
                          
                          return (
                            <div key={step} className="relative z-10 flex flex-col items-center w-1/4">
                              <div className={`w-6 h-6 md:w-8 md:h-8 rounded-full flex items-center justify-center border-2 mb-2 transition-colors duration-500 ${isCompleted ? 'border-green-600 bg-green-600 text-white' : 'border-gray-300 bg-white text-gray-300'}`}>
                                {isCompleted ? <Check size={14} strokeWidth={3} className="md:w-[16px] md:h-[16px]" /> : <div className="w-1.5 h-1.5 md:w-2 md:h-2 rounded-full bg-gray-300" />}
                              </div>
                              <p className={`text-center text-[11px] leading-tight px-1 md:px-2 ${isCurrent ? 'font-bold text-charcoal' : (isCompleted ? 'font-medium text-charcoal' : 'font-medium text-charcoal/40')}`}>
                                {step}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    
                    {/* Details below timeline */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mt-6 pt-4 border-t border-gray-100">
                      {selectedItem.orderStatus !== 'Delivered Successfully' && (
                        <div>
                          <p className="text-xs md:text-sm text-charcoal/60">Expected Delivery</p>
                          <p className="font-semibold text-sm md:text-base text-charcoal">
                            {selectedItem.customerInfo?.state === 'Tamil Nadu' ? '7–10 days' : 'depends on courier (usually 7–14 days)'}
                          </p>
                        </div>
                      )}
                      
                      {selectedItem.originalOrder?.trackingId && (
                        <div className="bg-[#fcfbf9] border border-[#e0d5c1] px-4 py-2 rounded-md">
                          <p className="text-xs md:text-sm text-charcoal/60 mb-1">Tracking Details</p>
                          <p className="font-semibold text-sm md:text-base text-[#C4A47C]">{selectedItem.originalOrder.trackingId}</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>


            {/* Delivery Details */}
            <div className="border border-charcoal/10 rounded-lg md:rounded-xl mb-4 overflow-hidden w-full min-w-0">
              <button 
                type="button"
                aria-expanded={showDelivery}
                onClick={() => setShowDelivery(!showDelivery)}
                className="w-full text-left p-3 md:p-4 border-b border-charcoal/5 flex justify-between items-center bg-white cursor-pointer hover:bg-charcoal/5 transition-colors"
              >
                <h4 className="font-bold text-charcoal text-[12px] md:text-base">Delivery details</h4>
                <ChevronDown size={16} className={`md:w-[20px] md:h-[20px] text-charcoal/40 transition-transform duration-300 ${showDelivery ? 'rotate-180' : ''}`} />
              </button>
              {showDelivery && (
                <div className="p-3 md:p-4 bg-[#FAF8F5] text-[11px] md:text-sm text-charcoal/80 leading-relaxed animate-fade-in w-full min-w-0">
                  <p className="font-medium text-charcoal mb-1">{selectedItem.orderStatus === 'Delivered Successfully' ? 'Delivered to' : 'Deliver to'} {selectedItem.customerInfo?.name?.toUpperCase() || 'CUSTOMER'}</p>
                  <p>{selectedItem.customerInfo?.address}</p>
                  <p>{selectedItem.customerInfo?.district}, {selectedItem.customerInfo?.state} - {selectedItem.customerInfo?.pincode}</p>
                  <p className="mt-1 md:mt-2 font-medium">{selectedItem.customerInfo?.phone}</p>
                </div>
              )}
            </div>

            {/* Price Details */}
            <div className="border border-charcoal/10 rounded-lg md:rounded-xl overflow-hidden mb-8 md:mb-12 w-full min-w-0">
              <button 
                type="button"
                aria-expanded={showPrice}
                onClick={() => setShowPrice(!showPrice)}
                className="w-full text-left p-3 md:p-4 border-b border-charcoal/5 flex justify-between items-center bg-white cursor-pointer hover:bg-charcoal/5 transition-colors"
              >
                <h4 className="font-bold text-charcoal text-[12px] md:text-base">Price details</h4>
                <ChevronDown size={16} className={`md:w-[20px] md:h-[20px] text-charcoal/40 transition-transform duration-300 ${showPrice ? 'rotate-180' : ''}`} />
              </button>
              {showPrice && (() => {
                const unitPrice = parsePrice(selectedItem.price);
                const qty = Number(selectedItem.quantity) || 1;
                const lineTotal = unitPrice * qty;
                const shippingCost = Number(selectedItem.originalOrder?.shippingCost) || 0;
                const orderTotal = selectedItem.originalOrder?.totalAmount ?? (lineTotal + shippingCost);

                return (
                  <div className="p-3 md:p-4 bg-[#FAF8F5] text-[11px] md:text-sm text-charcoal/80 animate-fade-in w-full min-w-0">
                    <div className="flex justify-between mb-1.5 md:mb-2">
                      <span>Item Price (₹ {formatPrice(selectedItem.price)} × {qty})</span>
                      <span className="font-medium text-charcoal">₹ {lineTotal.toLocaleString('en-IN')}</span>
                    </div>
                    
                    <div className="flex justify-between mb-3 md:mb-4 border-b border-charcoal/10 pb-3 md:pb-4">
                      <span>Shipping Fee</span>
                      <span className={shippingCost === 0 ? "text-green-600 font-medium" : "font-medium text-charcoal"}>
                        {shippingCost === 0 ? "FREE" : `₹ ${shippingCost.toLocaleString('en-IN')}`}
                      </span>
                    </div>

                    <div className="flex justify-between font-bold text-charcoal text-[13px] md:text-base">
                      <span>Full order total</span>
                      <span>₹ {parsePrice(orderTotal).toLocaleString('en-IN')}</span>
                    </div>
                    
                    {selectedItem.originalOrder?.transactionId ? (
                      <p className="text-[11px] md:text-xs text-charcoal/50 mt-2 md:mt-3">
                        Paid by {selectedItem.originalOrder?.paymentMode === 'TEST' ? 'Test Mode' : 'UPI Transfer'}
                      </p>
                    ) : null}
                  </div>
                );
              })()}
            </div>

          </div>

        {/* RIGHT SIDE: Review Form (Span 2) */}
        <div className="md:col-span-2 w-full min-w-0 md:sticky md:top-32">
          {/* Rate Experience */}
          <div className="bg-[#FAF8F5] p-4 md:p-8 rounded-lg md:rounded-xl shadow-sm border border-charcoal/5 mb-6 md:mb-8 w-full min-w-0">
            <h3 className="font-serif text-lg md:text-xl text-charcoal mb-4 md:mb-6">Write a Review</h3>
            
            {selectedItem.orderStatus !== 'Delivered Successfully' ? (
              <div className="text-center py-4 md:py-6">
                <p className="text-charcoal/60 text-[11px] md:text-sm">
                  Reviews become available once your item has been successfully delivered.
                </p>
              </div>
            ) : checkingReview ? (
              <div className="py-6 flex justify-center items-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#C4A47C]" />
              </div>
            ) : (alreadyReviewed || reviewSubmitted) ? (
              <div className="text-center py-4 md:py-6 animate-fade-in">
                <div className="w-10 h-10 md:w-12 md:h-12 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-2 md:mb-3">
                  <CheckCircle2 size={20} className="md:w-[24px] md:h-[24px] text-green-600" />
                </div>
                <p className="font-medium text-[12px] md:text-base text-charcoal">You've already reviewed this product</p>
              </div>
            ) : (
              <div className="flex flex-col gap-4 md:gap-6 animate-fade-in">
                <div className="flex items-center gap-2 md:gap-3 mb-1 md:mb-2">
                  {currentUser?.photoURL ? (
                    <img 
                      src={currentUser.photoURL} 
                      alt="User" 
                      className="w-8 h-8 md:w-10 md:h-10 rounded-full border border-charcoal/10" 
                      referrerPolicy="no-referrer" 
                    />
                  ) : (
                    <div className="w-8 h-8 md:w-10 md:h-10 rounded-full bg-charcoal/5 flex items-center justify-center text-charcoal/40 border border-charcoal/10">
                      <UserCircle size={20} className="md:w-[24px] md:h-[24px]" />
                    </div>
                  )}
                  <div>
                    <p className="text-[11px] md:text-sm font-medium text-charcoal">{currentUser?.displayName || 'Anonymous User'}</p>
                    <p className="text-[11px] md:text-xs text-charcoal/50">Posting publicly</p>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">Your Rating</label>
                  <div className="flex items-center gap-1 cursor-pointer">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        type="button"
                        key={star}
                        aria-label={`Rate ${star} out of 5 stars`}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center transition-transform hover:scale-110 focus:outline-none"
                        onClick={() => setReviewRating(star)}
                        onMouseEnter={() => setReviewHover(star)}
                        onMouseLeave={() => setReviewHover(0)}
                      >
                        <Star 
                          size={20} 
                          className={`md:w-[24px] md:h-[24px] transition-colors duration-200 ${(reviewHover || reviewRating) >= star ? 'text-[#C4A47C] fill-[#C4A47C]' : 'text-charcoal/20'}`} 
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] md:text-xs uppercase tracking-widest text-charcoal/60 mb-1.5 md:mb-2">Your Experience</label>
                  <textarea 
                    required
                    rows={4} 
                    placeholder="What did you love about this piece? How was the quality?"
                    className="w-full bg-white border border-charcoal/10 rounded-md md:rounded-lg p-3 md:p-4 outline-none focus:border-[#C4A47C] transition-colors resize-none text-[12px] md:text-sm shadow-inner"
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                  ></textarea>
                </div>

                <button 
                  onClick={handleSubmitReview}
                  disabled={submittingReview || !reviewText.trim()}
                  className="btn-luxury btn-luxury-solid w-full py-2.5 md:py-3.5 flex items-center justify-center gap-2 text-[11px] md:text-sm"
                >
                  {submittingReview ? <><Loader2 className="animate-spin" size={16} /> Posting...</> : 'Post Review'}
                </button>
              </div>
            )}
          </div>
        </div>

        </div>

        {/* You May Also Like Section */}
        {recommendedProducts.length > 0 && (
          <div className="mt-16 md:mt-24 mb-8">
            <h3 className="text-xl md:text-2xl font-serif text-charcoal mb-6 md:mb-8 text-center">You May Also Like</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-8 w-full min-w-0">
              {recommendedProducts.map(product => {
                const hasStock = product.stock > 0;
                return (
                  <div key={product.id} className="group flex flex-col">
                    <div className="relative aspect-[4/5] md:aspect-[3/4] overflow-hidden bg-[#FAF8F5] mb-3 md:mb-4 rounded-lg shadow-sm group-hover:shadow-md transition-shadow">
                      <Link to={`/product/${product.id}`} className="block w-full h-full cursor-pointer" aria-label={product.name}>
                        <img 
                          src={product.images[0]} 
                          alt={product.name} 
                          className={`absolute inset-0 w-full h-full object-contain md:object-cover mix-blend-multiply transition-all duration-700 ${product.images.length > 1 ? 'md:group-hover:opacity-0' : 'md:group-hover:scale-105'}`}
                          loading="lazy"
                        />
                        {product.images.length > 1 && (
                          <img 
                            src={product.images[1]} 
                            alt={`${product.name} worn`} 
                            className="absolute inset-0 w-full h-full object-contain md:object-cover mix-blend-multiply opacity-0 transition-all duration-700 md:group-hover:opacity-100 md:group-hover:scale-105"
                            loading="lazy"
                          />
                        )}
                        <div className="absolute inset-0 bg-black/5 opacity-0 md:group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                      </Link>
                      
                      <div className="absolute top-2 right-2 flex flex-col gap-1 items-end z-10 pointer-events-none">
                        {!hasStock && (
                          <div className="bg-red-900/90 text-white text-[8px] font-bold tracking-[0.2em] px-2 py-0.5 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                            OUT OF STOCK
                          </div>
                        )}
                        {hasStock && product.hasOffer && (
                          <div className="bg-[#C4A47C] text-white text-[8px] font-bold tracking-[0.2em] px-2 py-0.5 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                            {product.offerPercentage}% OFF
                          </div>
                        )}
                      </div>

                      {hasStock && (
                        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 md:translate-y-4 opacity-100 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 transition-all duration-500 w-[90%] md:w-[85%]">
                          <button 
                            type="button"
                            onClick={() => {
                              if (product.sizes?.length > 0) {
                                navigate(`/product/${product.id}`);
                                return;
                              }
                              addToCart({
                                id: product.id,
                                productId: product.id,
                                name: product.name,
                                price: `₹ ${product.finalPrice}`,
                                image: product.images[0],
                                ...(product.stock != null ? { stock: product.stock } : {})
                              });
                            }} 
                            className="btn-luxury btn-luxury-dark w-full bg-white/90 backdrop-blur-md py-1.5 md:py-2 text-[11px]"
                          >
                            ADD TO CART
                          </button>
                        </div>
                      )}
                    </div>
                    
                    <Link to={`/product/${product.id}`} className="flex flex-col items-center text-center px-1">
                      <h3 className="font-serif text-[11px] md:text-base text-charcoal mb-0.5 md:mb-1 line-clamp-1">{product.name}</h3>
                      <div className="flex items-center gap-1.5 md:gap-2">
                        {product.hasOffer && (
                          <span className="text-charcoal/40 text-[11px] line-through">₹ {formatPrice(product.basePrice)}</span>
                        )}
                        <p className="text-[#C4A47C] font-semibold text-[11px] md:text-[13px] tracking-wide">₹ {formatPrice(product.finalPrice)}</p>
                      </div>
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // === LIST VIEW ===
  return (
    <div key="list-view" className="pt-24 md:pt-35 pb-16 md:pb-24 px-4 md:px-12 w-full max-w-[100vw] md:max-w-[900px] mx-auto animate-page-fade min-h-[70vh] min-w-0 overflow-x-hidden">
      <div className="flex items-center gap-2 text-[11px] md:text-xs uppercase tracking-widest text-charcoal/40 mb-6 md:mb-8">
        <button onClick={() => navigate('/')} className="hover:text-charcoal transition-colors">Home</button>
        <ChevronRight size={10} className="md:w-[12px] md:h-[12px]" />
        <span className="text-charcoal font-medium">My Orders</span>
      </div>

      <h1 className="font-serif text-2xl md:text-4xl text-charcoal mb-6 md:mb-8">My Orders</h1>

      {allOrderItems.length === 0 ? (
        <div className="text-center py-12 md:py-16 bg-white border border-charcoal/10 rounded-xl md:rounded-2xl mx-auto w-full min-w-0 flex flex-col items-center">
          <img 
            src="/Mock-Images/logo.webp" 
            alt="Empty Orders Logo" 
            className="w-16 md:w-20 h-auto object-contain opacity-100 mb-3 md:mb-4"
          />
          <h2 className="font-serif text-lg md:text-xl text-charcoal mb-1.5 md:mb-2">No orders yet</h2>
          <p className="text-charcoal/60 mb-4 md:mb-6 text-[12px] md:text-base">When you place an order, it will appear here.</p>
          <button onClick={() => navigate('/products')} className="btn-luxury btn-luxury-solid px-6 md:px-8 py-2 md:py-3 text-[11px] md:text-sm">
            Start Shopping
          </button>
        </div>
      ) : (
        <div className="space-y-3 md:space-y-4 w-full min-w-0">
          {allOrderItems.map((item) => (
            <button 
              type="button"
              key={item.uniqueKey} 
              onClick={() => handleOpenDetails(item)}
              className="w-full text-left bg-white border border-charcoal/10 rounded-lg md:rounded-xl p-3 md:p-5 flex flex-col md:flex-row gap-3 md:gap-4 items-start md:items-center cursor-pointer hover:shadow-md transition-all group min-w-0"
            >
              {/* Product Image & Title (Left Side) */}
              <div className="flex gap-3 md:gap-4 flex-grow w-full min-w-0">
                <div className="w-16 h-16 md:w-20 md:h-20 bg-cream rounded-md overflow-hidden flex-shrink-0 border border-charcoal/5">
                  <img src={item.image} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </div>
                <div className="flex flex-col justify-center min-w-0">
                  <h3 className="font-medium text-charcoal text-[13px] md:text-base leading-snug line-clamp-2 md:pr-4">{item.name}</h3>
                  {item.size && (
                    <p className="text-[11px] md:text-xs text-[#C4A47C] font-semibold mt-0.5">Size: {item.size}</p>
                  )}
                  <p className="text-charcoal/50 text-[11px] md:text-xs mt-1 md:mt-1.5">Qty: {item.quantity}</p>
                </div>
              </div>

              {/* Price & Status (Right Side) */}
              {(() => {
                const unitPrice = parsePrice(item.price);
                const qty = Number(item.quantity) || 1;
                const lineTotal = unitPrice * qty;
                const orderTotal = item.originalOrder?.totalAmount ?? lineTotal;
                const isUncompleted = isPaymentNotCompleted(item.originalOrder);
                const isFailedOrCancelled = ['Cancelled', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout'].includes(item.orderStatus);
                const isPending = item.orderStatus === 'Pending Payment';
                const isFinalOrFailed = ['Delivered Successfully', 'Cancelled', 'Payment Failed', 'Payment Cancelled', 'Payment Timeout'].includes(item.orderStatus);

                return (
                  <div className="flex flex-row md:flex-col items-center md:items-end justify-between md:justify-center w-full md:w-[220px] flex-shrink-0 border-t md:border-t-0 border-charcoal/10 pt-3 md:pt-0 mt-2 md:mt-0 min-w-0">
                    <div className="flex flex-col items-start md:items-end mb-0 md:mb-2">
                      <p className="font-semibold text-charcoal text-[13px] md:text-sm">₹ {lineTotal.toLocaleString('en-IN')}</p>
                      <p className="text-[11px] md:text-xs text-charcoal/50">Full order total: ₹ {parsePrice(orderTotal).toLocaleString('en-IN')}</p>
                    </div>
                    <div className="text-right flex flex-col items-end min-w-0">
                      {item.originalOrder?.trackingId && !isFailedOrCancelled && !isUncompleted && (
                        <div className="bg-[#fcfbf9] border border-[#e0d5c1] px-2 py-1 rounded mb-1 text-[11px] md:text-xs">
                          <span className="text-[#C4A47C] font-semibold">Tracking:</span> {item.originalOrder.trackingId}
                        </div>
                      )}
                      <div className="flex items-center justify-end gap-1 md:gap-1.5 text-[11px] md:text-xs font-medium">
                        {isUncompleted ? (
                          <>
                            <Clock size={14} className="text-gray-400" />
                            <span className="text-gray-600 bg-gray-100 px-2 py-0.5 rounded border border-gray-200">
                              Payment not completed
                            </span>
                          </>
                        ) : (
                          <>
                            {getStatusIcon(item.orderStatus)}
                            <span className={
                              isFailedOrCancelled
                                ? 'text-red-600'
                                : isPending
                                ? 'text-amber-600'
                                : 'text-green-700'
                            }>
                              {isPending
                                ? 'Payment being confirmed'
                                : item.orderStatus === 'Order Confirmed'
                                ? `Confirmed on ${getPaidDateStr(item.originalOrder)}`
                                : `${item.orderStatus} on ${item.orderDateStr}`}
                            </span>
                          </>
                        )}
                      </div>
                      {!isFinalOrFailed && !isUncompleted && (
                        <p className="text-[11px] text-[#C4A47C] font-semibold mt-1">
                          Expected Delivery: {item.customerInfo?.state === 'Tamil Nadu' ? '7–10 days' : 'depends on courier (usually 7–14 days)'}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })()}
            </button>
          ))}
        </div>
      )}

      {/* You May Also Like Section */}
      {recommendedProducts.length > 0 && (
        <div className="mt-16 md:mt-24 mb-8 w-full min-w-0">
          <h3 className="text-xl md:text-2xl font-serif text-charcoal mb-6 md:mb-8 text-center">You May Also Like</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-8 w-full min-w-0">
            {recommendedProducts.map(product => {
              const hasStock = product.stock > 0;
              return (
                <div key={product.id} className="group flex flex-col">
                  <div className="relative aspect-[4/5] md:aspect-[3/4] overflow-hidden bg-[#FAF8F5] mb-3 md:mb-4 rounded-lg shadow-sm group-hover:shadow-md transition-shadow">
                    <Link to={`/product/${product.id}`} className="block w-full h-full cursor-pointer" aria-label={product.name}>
                      <img 
                        src={product.images[0]} 
                        alt={product.name} 
                        className={`absolute inset-0 w-full h-full object-contain md:object-cover mix-blend-multiply transition-all duration-700 ${product.images.length > 1 ? 'md:group-hover:opacity-0' : 'md:group-hover:scale-105'}`}
                        loading="lazy"
                      />
                      {product.images.length > 1 && (
                        <img 
                          src={product.images[1]} 
                          alt={`${product.name} worn`} 
                          className="absolute inset-0 w-full h-full object-contain md:object-cover mix-blend-multiply opacity-0 transition-all duration-700 md:group-hover:opacity-100 md:group-hover:scale-105"
                          loading="lazy"
                        />
                      )}
                      <div className="absolute inset-0 bg-black/5 opacity-0 md:group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                    </Link>
                    
                    <div className="absolute top-2 right-2 flex flex-col gap-1 items-end z-10 pointer-events-none">
                      {!hasStock && (
                        <div className="bg-red-900/90 text-white text-[8px] font-bold tracking-[0.2em] px-2 py-0.5 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                          OUT OF STOCK
                        </div>
                      )}
                      {hasStock && product.hasOffer && (
                        <div className="bg-[#C4A47C] text-white text-[8px] font-bold tracking-[0.2em] px-2 py-0.5 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                          {product.offerPercentage}% OFF
                        </div>
                      )}
                    </div>

                    {hasStock && (
                      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 md:translate-y-4 opacity-100 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 transition-all duration-500 w-[90%] md:w-[85%]">
                        <button 
                          type="button"
                          onClick={() => {
                            if (product.sizes?.length > 0) {
                              navigate(`/product/${product.id}`);
                              return;
                            }
                            addToCart({
                              id: product.id,
                              productId: product.id,
                              name: product.name,
                              price: `₹ ${product.finalPrice}`,
                              image: product.images[0],
                              ...(product.stock != null ? { stock: product.stock } : {})
                            });
                          }} 
                          className="btn-luxury btn-luxury-dark w-full bg-white/90 backdrop-blur-md py-1.5 md:py-2 text-[11px]"
                        >
                          ADD TO CART
                        </button>
                      </div>
                    )}
                  </div>
                  
                  <Link to={`/product/${product.id}`} className="flex flex-col items-center text-center px-1">
                    <h3 className="font-serif text-[11px] md:text-base text-charcoal mb-0.5 md:mb-1 line-clamp-1">{product.name}</h3>
                    <div className="flex items-center gap-1.5 md:gap-2">
                      {product.hasOffer && (
                        <span className="text-charcoal/40 text-[11px] line-through">₹ {formatPrice(product.basePrice)}</span>
                      )}
                      <p className="text-[#C4A47C] font-semibold text-[11px] md:text-[13px] tracking-wide">₹ {formatPrice(product.finalPrice)}</p>
                    </div>
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default MyOrders;
