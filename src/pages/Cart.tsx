import { useState, useEffect } from 'react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { Trash2, ArrowRight, Minus, Plus, } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { formatPrice } from '../utils/price';

const Cart = () => {
  const { cartItems, removeFromCart, updateQuantity, cartTotal } = useCart();
  const { currentUser, signInWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [liveProducts, setLiveProducts] = useState<Record<string, any>>({});

  const productIdsKey = Array.from(
    new Set(cartItems.map(item => String(item.productId || item.id)))
  )
    .sort()
    .join(',');

  useEffect(() => {
    let isMounted = true;
    const uniqueIds = productIdsKey ? productIdsKey.split(',') : [];
    if (uniqueIds.length === 0) return;

    const fetchLiveProducts = async () => {
      const liveMap: Record<string, any> = {};
      await Promise.all(
        uniqueIds.map(async (prodId) => {
          try {
            const snap = await getDoc(doc(db, 'products', prodId));
            if (snap.exists()) {
              liveMap[prodId] = snap.data();
            } else {
              liveMap[prodId] = { __deleted: true };
            }
          } catch (err) {
            console.error(`Failed to fetch live product ${prodId}:`, err);
          }
        })
      );
      if (isMounted) {
        setLiveProducts(liveMap);
      }
    };

    fetchLiveProducts();
    return () => { isMounted = false; };
  }, [productIdsKey]);

  const hasUnavailableItems = cartItems.some(item => {
    const live = liveProducts[String(item.productId || item.id)];
    return live?.archived === true || live?.__deleted === true;
  });

  if (cartItems.length === 0) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center pt-16 md:pt-24 px-4 md:px-8">
        <div className="mb-4 md:mb-6">
          <img 
            src="/Mock-Images/logo.webp" 
            alt="Empty Cart Logo" 
            className="w-20 md:w-28 h-auto object-contain opacity-100"
          />
        </div>
        <h1 className="font-serif text-2xl md:text-4xl text-charcoal mb-3 md:mb-4">Your Cart is Empty</h1>
        <p className="text-charcoal/60 mb-6 md:mb-8 max-w-md text-center text-[12px] md:text-base">Looks like you haven't added any elegant pieces to your collection yet.</p>
        <Link to="/products" className="btn-luxury btn-luxury-solid px-8 py-3 md:px-10 md:py-4 text-[11px] md:text-sm">
          Explore Collections
        </Link>
      </div>
    );
  }

  return (
    <div className="pt-24 md:pt-32 pb-16 md:pb-24 px-4 md:px-12 max-w-[100vw] md:max-w-7xl overflow-x-hidden mx-auto min-h-screen w-full min-w-0">
      <h1 className="text-2xl md:text-4xl font-serif text-charcoal mb-6 md:mb-10 border-b border-charcoal/10 pb-4 md:pb-6">Shopping Cart</h1>
      
      <div className="flex flex-col md:flex-row gap-8 md:gap-16 w-full min-w-0">
        {/* Cart Items List */}
        <div className="flex-1 min-w-0">
          <div className="space-y-6 md:space-y-8">
            {cartItems.map(item => {
              const live = liveProducts[String(item.productId || item.id)];
              const isUnavailable = live?.archived === true || live?.__deleted === true;
              const effectiveStock = live?.stock !== undefined && !live?.__deleted ? Number(live.stock) : item.stock;
              const maxQty = effectiveStock != null ? Math.min(effectiveStock, 20) : 20;
              return (
              <div key={item.id} className="flex gap-4 md:gap-6 py-4 md:py-6 border-b border-charcoal/10 group min-w-0">
                {/* Item Image */}
                <Link to={`/product/${item.productId || item.id}`} className="w-24 md:w-32 aspect-[4/5] bg-cream rounded-lg overflow-hidden flex-shrink-0">
                  <img src={item.image} alt={item.name} className="w-full h-full object-cover mix-blend-multiply transition-transform duration-500 group-hover:scale-105" />
                </Link>
                
                {/* Item Details */}
                <div className="flex flex-col flex-grow justify-between min-w-0">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <Link to={`/product/${item.productId || item.id}`} className="font-serif text-[15px] md:text-xl text-charcoal hover:text-black transition-colors block mb-1 truncate">
                        {item.name}
                      </Link>
                      {item.size && (
                        <p className="text-[11px] md:text-xs text-charcoal/70 mb-1">
                          Size: <span className="font-medium text-[#C4A47C]">{item.size}</span>
                        </p>
                      )}
                      <p className="text-[#C4A47C] font-medium text-[13px] md:text-base">₹ {formatPrice(item.price)}</p>
                      {isUnavailable && (
                        <p className="mt-1.5 inline-block bg-red-900/90 text-white text-[10px] font-bold tracking-[0.15em] px-2 py-0.5 uppercase rounded-sm">
                          No longer available
                        </p>
                      )}
                    </div>
                    <button 
                      onClick={() => removeFromCart(item.id)}
                      className="text-charcoal/40 hover:text-red-500 transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center -mr-2 md:-mr-0 flex-shrink-0"
                      aria-label="Remove item"
                    >
                      <Trash2 size={16} className="md:w-[18px] md:h-[18px]" />
                    </button>
                  </div>
                  
                  {/* Quantity Controls */}
                  <div className="flex items-center gap-4 mt-3 md:mt-4">
                    <div className="flex items-center border border-charcoal/20 rounded-full px-1 md:px-2">
                      <button 
                        type="button"
                        onClick={() => updateQuantity(item.id, item.quantity - 1, effectiveStock)}
                        aria-label="Decrease quantity"
                        className="text-charcoal/60 hover:text-charcoal min-w-[40px] min-h-[40px] flex items-center justify-center transition-colors"
                      >
                        <Minus size={12} className="md:w-[14px] md:h-[14px]" />
                      </button>
                      <span className="w-6 md:w-8 text-center text-xs md:text-sm font-medium text-charcoal">{item.quantity}</span>
                      <button 
                        type="button"
                        onClick={() => updateQuantity(item.id, item.quantity + 1, effectiveStock)}
                        aria-label="Increase quantity"
                        disabled={isUnavailable || item.quantity >= maxQty}
                        className={`text-charcoal/60 hover:text-charcoal min-w-[40px] min-h-[40px] flex items-center justify-center transition-colors ${(isUnavailable || item.quantity >= maxQty) ? 'opacity-30 cursor-not-allowed' : ''}`}
                        title={isUnavailable ? 'No longer available' : (item.quantity >= maxQty ? (effectiveStock != null && effectiveStock < 20 ? `Only ${effectiveStock} in stock` : 'Maximum 20 per item') : undefined)}
                      >
                        <Plus size={12} className="md:w-[14px] md:h-[14px]" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>
        
        {/* Order Summary Side */}
        <div className="w-full md:w-[380px] flex-shrink-0 min-w-0">
          <div className="bg-cream/50 border border-charcoal/10 rounded-2xl p-6 md:p-8 md:sticky top-32">
            <h2 className="font-serif text-xl md:text-2xl text-charcoal mb-4 md:mb-6">Order Summary</h2>
            
            <div className="space-y-3 md:space-y-4 text-xs md:text-sm mb-4 md:mb-6 border-b border-charcoal/10 pb-4 md:pb-6">
              <div className="flex justify-between text-charcoal/70">
                <span>Subtotal</span>
                <span>₹ {cartTotal.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-charcoal/70">
                <span>Estimated Shipping</span>
                <span className="text-charcoal/60 uppercase tracking-wider text-[11px] font-bold">Calculated at Checkout</span>
              </div>
            </div>
            
            <div className="flex justify-between items-center mb-6 md:mb-8">
              <span className="font-serif text-[17px] md:text-xl text-charcoal">Total</span>
              <span className="font-serif text-xl md:text-2xl text-charcoal">₹ {cartTotal.toLocaleString('en-IN')}</span>
            </div>
            
            {hasUnavailableItems && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4 text-center font-medium">
                Remove unavailable items to proceed to checkout.
              </p>
            )}

            <button 
              type="button"
              disabled={hasUnavailableItems}
              onClick={async () => {
                if (hasUnavailableItems) return;
                if (!currentUser) {
                  try {
                    await signInWithGoogle();
                    navigate('/checkout');
                  } catch (err: any) {
                    if (err?.code !== 'auth/popup-closed-by-user') {
                      console.error('Sign in failed:', err);
                    }
                  }
                } else {
                  navigate('/checkout');
                }
              }}
              className="btn-luxury btn-luxury-solid w-full py-3 md:py-4 flex items-center justify-center gap-2 text-[11px] md:text-[13px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {currentUser ? 'Proceed to Checkout' : 'Sign in to Checkout'} <ArrowRight size={14} className="md:w-[16px] md:h-[16px]" />
            </button>
            
            <p className="text-center text-[11px] text-charcoal/50 mt-4 md:mt-4 uppercase tracking-widest">
              Secure & Encrypted Checkout
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Cart;
