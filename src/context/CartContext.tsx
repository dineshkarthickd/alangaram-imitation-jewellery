import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import { useAuth } from './AuthContext';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';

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
        } catch {}
      }

      prevUidRef.current = currentUid;
    }
  }, [currentUser, loading]);

  // 1. Initial Sync when user logs in
  useEffect(() => {
    const syncWithCloud = async () => {
      if (currentUser) {
        try {
          const userRef = doc(db, 'users', currentUser.uid);
          const snap = await getDoc(userRef);
          const cloudData = snap.exists() ? snap.data().cart || [] : [];
          
          let localData: CartItem[] = [];
          try {
            localData = JSON.parse(localStorage.getItem('alangaram_cart') || '[]');
          } catch {
            localData = [];
          }
          const merged = [...cloudData];
          
          localData.forEach((localItem: CartItem) => {
            const existing = merged.find(c => c.id === localItem.id);
            if (!existing) {
              merged.push(localItem);
            } else {
              existing.quantity = Math.max(existing.quantity, localItem.quantity);
              if (localItem.stock != null) existing.stock = localItem.stock;
            }
          });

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
    localStorage.setItem('alangaram_cart', JSON.stringify(cartItems));
    if (currentUser && isCloudSynced) {
      setDoc(doc(db, 'users', currentUser.uid), { cart: cartItems }, { merge: true }).catch(err => {
        console.error("Failed to save cart to cloud:", err);
      });
    }
  }, [cartItems, currentUser, isCloudSynced]);

  const addToCart = (product: Omit<CartItem, 'quantity'>) => {
    // Fire smooth luxury popper animation from BOTH sides using a single burst for buttery 60fps performance
    const confettiSettings = {
      particleCount: 100,
      spread: 80,
      startVelocity: 45,
      colors: ['#C4A47C', '#D4AF37', '#FAF8F5', '#36322E'],
      zIndex: 9999,
      disableForReducedMotion: true
    };

    // Left Cannon
    confetti({
      ...confettiSettings,
      angle: 60,
      origin: { x: 0, y: 0.8 }
    });
    
    // Right Cannon
    confetti({
      ...confettiSettings,
      angle: 120,
      origin: { x: 1, y: 0.8 }
    });

    const cleanProduct = Object.fromEntries(
      Object.entries(product).filter(([, v]) => v !== undefined)
    ) as Omit<CartItem, 'quantity'>;

    setCartItems(prev => {
      const existing = prev.find(item => item.id === cleanProduct.id);
      if (existing) {
        const newQty = existing.quantity + 1;
        if (existing.stock != null && newQty > existing.stock) {
          return prev;
        }
        return prev.map(item => item.id === cleanProduct.id ? { ...item, quantity: newQty } : item);
      }
      return [...prev, { ...cleanProduct, quantity: 1 }];
    });
  };

  const removeFromCart = (id: string | number) => {
    setCartItems(prev => prev.filter(item => item.id !== id));
  };

  const updateQuantity = (id: string | number, quantity: number) => {
    if (quantity < 1) return;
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

  const clearCart = () => setCartItems([]);

  const cartCount = cartItems.reduce((total, item) => total + item.quantity, 0);

  // Helper to parse string prices like "₹ 4,999" into numbers for calculation
  const parsePrice = (priceStr: string) => parseInt(priceStr.replace(/\D/g, '')) || 0;
  
  const cartTotal = cartItems.reduce((total, item) => total + (parsePrice(item.price) * item.quantity), 0);

  return (
    <CartContext.Provider value={{ cartItems, addToCart, removeFromCart, updateQuantity, updateItemPrice, clearCart, cartCount, cartTotal }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (context === undefined) throw new Error('useCart must be used within a CartProvider');
  return context;
};
