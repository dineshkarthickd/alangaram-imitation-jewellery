import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import { AlertCircle } from 'lucide-react';
import { useAuth } from './AuthContext';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, auth } from '../config/firebase';
import { parsePrice } from '../utils/price';

export interface CartItem {
  id: string | number;
  productId?: string | number;
  name: string;
  price: string;
  image: string;
  quantity: number;
  size?: string;
  stock?: number;
}

interface CartContextType {
  cartItems: CartItem[];
  addToCart: (item: Omit<CartItem, 'quantity'>) => void;
  removeFromCart: (id: string | number) => void;
  updateQuantity: (id: string | number, quantity: number) => void;
  updateItemPrice: (id: string | number, price: string) => void;
  clearCart: () => void;
  cartCount: number;
  cartTotal: number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, loading } = useAuth();
  const [isCloudSynced, setIsCloudSynced] = useState(false);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('alangaram_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const prevUidRef = useRef<string | null | undefined>(undefined);

  // Clear state and localStorage only on a real sign-out (when changing from a uid to null)
  useEffect(() => {
    if (!loading) {
      const prevUid = prevUidRef.current;
      const currentUid = currentUser?.uid || null;

      if (prevUid && !currentUid) {
        setIsCloudSynced(false);
        setCartItems([]);
        try {
          localStorage.removeItem('alangaram_cart');
          localStorage.removeItem('alangaram_guest_cart');
        } catch {}
      }

      prevUidRef.current = currentUid;
    }
  }, [currentUser, loading]);

  // 1. Initial Sync when user logs in
  useEffect(() => {
    const syncWithCloud = async () => {
      if (currentUser) {
        const syncUid = currentUser.uid;
        try {
          const userRef = doc(db, 'users', syncUid);
          const snap = await getDoc(userRef);

          // If auth user changed while the sync was in flight, ignore the result
          if (auth.currentUser?.uid !== syncUid) {
            return;
          }

          // Cloud copy is the source of truth
          const cloudData: CartItem[] = snap.exists() ? (snap.data().cart || []) : [];
          const merged: CartItem[] = [...cloudData];

          // Add only items that were added while logged out (guest session)
          let guestData: CartItem[] = [];
          try {
            guestData = JSON.parse(localStorage.getItem('alangaram_guest_cart') || '[]');
          } catch {
            guestData = [];
          }

          guestData.forEach((guestItem: CartItem) => {
            const existing = merged.find(c => c.id === guestItem.id);
            if (!existing) {
              merged.push(guestItem);
            } else {
              const combinedQty = existing.quantity + guestItem.quantity;
              existing.quantity = existing.stock != null ? Math.min(combinedQty, existing.stock) : combinedQty;
              if (guestItem.stock != null) existing.stock = guestItem.stock;
            }
          });

          // Clear guest session additions once merged
          try {
            localStorage.removeItem('alangaram_guest_cart');
          } catch {}

          if (auth.currentUser?.uid !== syncUid) {
            return;
          }

          setCartItems(merged);
          await setDoc(userRef, { cart: merged }, { merge: true });
          setIsCloudSynced(true);
        } catch (error) {
          console.error("Error syncing cart with cloud:", error);
        }
      } else {
        setIsCloudSynced(false);
      }
    };
    syncWithCloud();
  }, [currentUser]);

  // 2. Save changes to both LocalStorage and Cloud
  useEffect(() => {
    try {
      localStorage.setItem('alangaram_cart', JSON.stringify(cartItems));
    } catch {}
    if (currentUser && isCloudSynced) {
      setDoc(doc(db, 'users', currentUser.uid), { cart: cartItems }, { merge: true }).catch(err => {
        console.error("Failed to save cart to cloud:", err);
      });
    }
  }, [cartItems, currentUser, isCloudSynced]);

  const [stockNotification, setStockNotification] = useState<string | null>(null);
  const notificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showStockNotification = (msg: string) => {
    if (notificationTimerRef.current) clearTimeout(notificationTimerRef.current);
    setStockNotification(msg);
    notificationTimerRef.current = setTimeout(() => {
      setStockNotification(null);
    }, 3000);
  };

  const addToCart = (product: Omit<CartItem, 'quantity'>) => {
    const cleanProduct = Object.fromEntries(
      Object.entries(product).filter(([, v]) => v !== undefined)
    ) as Omit<CartItem, 'quantity'>;

    const existing = cartItems.find(item => item.id === cleanProduct.id);
    const effectiveStock = existing?.stock ?? cleanProduct.stock;

    // Ceiling check
    if (existing) {
      if (effectiveStock != null && existing.quantity >= effectiveStock) {
        showStockNotification(`Only ${effectiveStock} in stock`);
        return;
      }
    } else {
      if (effectiveStock != null && effectiveStock < 1) {
        showStockNotification('Only 0 in stock');
        return;
      }
    }

    // Fire smooth luxury popper animation ONLY when something was actually added
    const confettiSettings = {
      particleCount: 100,
      spread: 80,
      startVelocity: 45,
      colors: ['#C4A47C', '#D4AF37', '#FAF8F5', '#36322E'],
      zIndex: 9999,
      disableForReducedMotion: true
    };

    confetti({
      ...confettiSettings,
      angle: 60,
      origin: { x: 0, y: 0.8 }
    });
    
    confetti({
      ...confettiSettings,
      angle: 120,
      origin: { x: 1, y: 0.8 }
    });

    // Track in guest additions if user is not logged in
    if (!currentUser) {
      try {
        const guestData: CartItem[] = JSON.parse(localStorage.getItem('alangaram_guest_cart') || '[]');
        const existingIdx = guestData.findIndex(item => item.id === cleanProduct.id);
        if (existingIdx >= 0) {
          guestData[existingIdx].quantity += 1;
          if (cleanProduct.stock != null) guestData[existingIdx].stock = cleanProduct.stock;
        } else {
          guestData.push({ ...cleanProduct, quantity: 1 });
        }
        localStorage.setItem('alangaram_guest_cart', JSON.stringify(guestData));
      } catch {}
    }

    setCartItems(prev => {
      const prevExisting = prev.find(item => item.id === cleanProduct.id);
      if (prevExisting) {
        const newQty = prevExisting.quantity + 1;
        const limit = prevExisting.stock ?? cleanProduct.stock;
        if (limit != null && newQty > limit) {
          return prev;
        }
        return prev.map(item => item.id === cleanProduct.id ? { 
          ...item, 
          quantity: newQty,
          ...(cleanProduct.stock !== undefined ? { stock: cleanProduct.stock } : {})
        } : item);
      }
      return [...prev, { ...cleanProduct, quantity: 1 }];
    });
  };

  const removeFromCart = (id: string | number) => {
    if (!currentUser) {
      try {
        const guestData: CartItem[] = JSON.parse(localStorage.getItem('alangaram_guest_cart') || '[]');
        const updated = guestData.filter(item => item.id !== id);
        localStorage.setItem('alangaram_guest_cart', JSON.stringify(updated));
      } catch {}
    }
    setCartItems(prev => prev.filter(item => item.id !== id));
  };

  const updateQuantity = (id: string | number, quantity: number) => {
    if (quantity < 1) return;
    const existing = cartItems.find(item => item.id === id);
    if (existing?.stock != null && quantity > existing.stock) {
      showStockNotification(`Only ${existing.stock} in stock`);
    }
    if (!currentUser) {
      try {
        const guestData: CartItem[] = JSON.parse(localStorage.getItem('alangaram_guest_cart') || '[]');
        const guestItem = guestData.find(item => item.id === id);
        if (guestItem) {
          guestItem.quantity = existing?.stock != null ? Math.min(quantity, existing.stock) : quantity;
          localStorage.setItem('alangaram_guest_cart', JSON.stringify(guestData));
        }
      } catch {}
    }
    setCartItems(prev => prev.map(item => {
      if (item.id === id) {
        const finalQty = item.stock != null ? Math.min(quantity, item.stock) : quantity;
        return { ...item, quantity: finalQty };
      }
      return item;
    }));
  };

  const updateItemPrice = (id: string | number, price: string) => {
    setCartItems(prev => prev.map(item => item.id === id ? { ...item, price } : item));
  };

  const clearCart = () => {
    setCartItems([]);
    try {
      localStorage.removeItem('alangaram_cart');
      localStorage.removeItem('alangaram_guest_cart');
    } catch {}
    if (currentUser?.uid) {
      setDoc(doc(db, 'users', currentUser.uid), { cart: [] }, { merge: true }).catch(err => {
        console.error("Failed to clear cloud cart:", err);
      });
    }
  };

  const cartCount = cartItems.reduce((total, item) => total + item.quantity, 0);

  const cartTotal = cartItems.reduce((total, item) => total + (parsePrice(item.price) * item.quantity), 0);

  return (
    <CartContext.Provider value={{ cartItems, addToCart, removeFromCart, updateQuantity, updateItemPrice, clearCart, cartCount, cartTotal }}>
      {children}
      {stockNotification && (
        <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 md:bottom-24 md:right-8 z-[9999] bg-[#36322E] text-[#FAF8F5] text-xs md:text-sm px-4 py-3 rounded-lg shadow-2xl border border-[#C4A47C]/40 animate-fade-in flex items-center gap-2.5">
          <AlertCircle size={16} className="text-[#C4A47C] shrink-0" />
          <span>{stockNotification}</span>
        </div>
      )}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (context === undefined) throw new Error('useCart must be used within a CartProvider');
  return context;
};
