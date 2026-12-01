import React, { useState, useEffect } from 'react';
import { useWishlist, type WishlistItem } from '../context/WishlistContext';
import { useCart } from '../context/CartContext';
import { Trash2, ShoppingBag } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { formatPrice } from '../utils/price';

const Wishlist = () => {
  const { wishlistItems, removeFromWishlist } = useWishlist();
  const { addToCart } = useCart();
  const navigate = useNavigate();

  // Load live product docs by ID to reflect current prices and inventory levels
  const [liveProducts, setLiveProducts] = useState<Record<string, any>>({});

  useEffect(() => {
    let isMounted = true;
    const fetchLiveProducts = async () => {
      if (wishlistItems.length === 0) return;
      const liveMap: Record<string, any> = {};

      await Promise.all(
        wishlistItems.map(async (item) => {
          try {
            const snap = await getDoc(doc(db, 'products', item.id));
            if (snap.exists()) {
              liveMap[item.id] = snap.data();
            }
          } catch (err) {
            console.error(`Failed to fetch live product ${item.id}:`, err);
          }
        })
      );

      if (isMounted) {
        setLiveProducts(liveMap);
      }
    };

    fetchLiveProducts();
    return () => { isMounted = false; };
  }, [wishlistItems]);

  const handleAddToCart = (e: React.MouseEvent, item: WishlistItem, live?: any) => {
    e.preventDefault();
    if (live?.archived === true) return;

    const effectiveStock = live?.stock !== undefined ? live.stock : item.stock;
    const effectivePrice = live?.finalPrice != null ? `₹ ${formatPrice(live.finalPrice)}` : item.price;
    const effectiveSizes = live?.sizes !== undefined ? live.sizes : item.sizes;

    if (effectiveSizes && Array.isArray(effectiveSizes) && effectiveSizes.length > 0) {
      navigate(`/product/${item.id}`);
      return;
    }

    addToCart({
      id: item.id,
      productId: item.id,
      name: live?.name || item.name,
      price: effectivePrice,
      image: live?.images?.[0] || item.image,
      ...(effectiveStock != null ? { stock: effectiveStock } : {})
    });
  };

  if (wishlistItems.length === 0) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center pt-16 md:pt-24 px-4 md:px-8">
        <div className="mb-4 md:mb-6">
          <img 
            src="/Mock-Images/logo.webp" 
            alt="Empty Wishlist Logo" 
            className="w-20 md:w-28 h-auto object-contain opacity-100"
          />
        </div>
        <h1 className="font-serif text-2xl md:text-4xl text-charcoal mb-3 md:mb-4">Your Wishlist is Empty</h1>
        <p className="text-charcoal/60 mb-6 md:mb-8 max-w-md text-center text-[12px] md:text-base">Save your favorite pieces here to review them later.</p>
        <Link to="/products" className="btn-luxury btn-luxury-solid px-8 py-3 md:px-10 md:py-4 text-[10px] md:text-sm">
          Explore Collections
        </Link>
      </div>
    );
  }

  return (
    <div className="pt-24 md:pt-32 pb-16 md:pb-24 px-4 md:px-12 max-w-[100vw] md:max-w-7xl overflow-x-hidden mx-auto min-h-screen w-full min-w-0">
      <h1 className="text-2xl md:text-4xl font-serif text-charcoal mb-6 md:mb-10 border-b border-charcoal/10 pb-4 md:pb-6">My Wishlist</h1>
      
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-10 md:gap-x-8 md:gap-y-16">
        {wishlistItems.map((item) => {
          const live = liveProducts[item.id];
          const isArchived = live?.archived === true;
          const effectiveStock = live?.stock !== undefined ? live.stock : item.stock;
          const hasStock = effectiveStock != null ? effectiveStock > 0 : true;
          const isAvailable = !isArchived && hasStock;
          const effectivePrice = live?.finalPrice != null ? `₹ ${formatPrice(live.finalPrice)}` : item.price;
          const effectiveBasePrice = live?.basePrice != null ? `₹ ${formatPrice(live.basePrice)}` : item.basePrice;
          const effectiveHasOffer = live?.hasOffer !== undefined ? live.hasOffer : item.hasOffer;
          const effectiveOfferPercentage = live?.offerPercentage !== undefined ? live.offerPercentage : item.offerPercentage;

          return (
            <div key={item.id} className="group flex flex-col">
              <div className="relative aspect-[3/4] overflow-hidden bg-[#FAF8F5] mb-4 md:mb-6 rounded-lg shadow-sm group-hover:shadow-md transition-shadow">
                <Link to={`/product/${item.id}`}>
                  <img 
                    src={live?.images?.[0] || item.image} 
                    alt={live?.name || item.name} 
                    className="absolute inset-0 w-full h-full object-cover md:mix-blend-multiply transition-transform duration-700 group-hover:scale-105"
                    loading="lazy"
                  />
                </Link>
                
                {/* Badges container */}
                <div className="absolute top-3 right-3 flex flex-col gap-2 items-end z-10 pointer-events-none">
                  {isArchived ? (
                    <div className="bg-red-900/90 text-white text-[9px] font-bold tracking-[0.2em] px-2 py-1 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                      No longer available
                    </div>
                  ) : !hasStock ? (
                    <div className="bg-red-900/90 text-white text-[9px] font-bold tracking-[0.2em] px-2 py-1 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                      OUT OF STOCK
                    </div>
                  ) : effectiveHasOffer ? (
                    <div className="bg-[#C4A47C] text-white text-[9px] font-bold tracking-[0.2em] px-2 py-1 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                      {effectiveOfferPercentage}% OFF
                    </div>
                  ) : null}
                </div>
                
                <button 
                  onClick={(e) => {
                    e.preventDefault();
                    removeFromWishlist(item.id);
                  }}
                  className="absolute top-3 left-3 bg-white/80 backdrop-blur-md p-1.5 md:p-2 rounded-full text-charcoal/60 hover:text-red-500 hover:bg-white transition-all shadow-sm z-20"
                  aria-label="Remove from wishlist"
                >
                  <Trash2 size={16} />
                </button>

                {/* Quick Add Button */}
                {isAvailable && (
                  <div className="absolute bottom-3 md:bottom-4 left-1/2 -translate-x-1/2 translate-y-0 opacity-100 md:translate-y-4 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 transition-all duration-500 w-[90%] md:w-[85%] z-20">
                    <button 
                      onClick={(e) => handleAddToCart(e, item, live)} 
                      className="btn-luxury btn-luxury-dark w-full bg-white/90 backdrop-blur-md py-2 md:py-3.5 text-[9px] md:text-xs shadow-md flex items-center justify-center gap-2"
                    >
                      <ShoppingBag size={12} className="md:w-4 md:h-4" /> ADD TO CART
                    </button>
                  </div>
                )}
              </div>
              
              <div className="flex flex-col items-center text-center px-1 md:px-0 mt-auto">
                <Link to={`/product/${item.id}`}>
                  <h3 className="font-serif text-[14px] md:text-lg text-charcoal mb-1 md:mb-2 leading-snug hover:opacity-70 transition-opacity">{live?.name || item.name}</h3>
                </Link>
                <div className="flex items-center gap-2 md:gap-3">
                  {effectiveHasOffer && (
                    <span className="text-charcoal/40 text-[11px] md:text-[13px] line-through">{effectiveBasePrice}</span>
                  )}
                  <p className="text-[#C4A47C] font-semibold text-[13px] md:text-[15px] tracking-wide">{effectivePrice}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Wishlist;
