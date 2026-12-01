import { createContext, useContext, useState, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, auth } from '../config/firebase';

export interface WishlistItem {
  id: string;
  name: string;
  price: string;
  image: string;
  basePrice?: string;
  hasOffer?: boolean;
  offerPercentage?: number;
  stock?: number;
  sizes?: string[];
}

interface WishlistContextType {
  wishlistItems: WishlistItem[];
  addToWishlist: (item: WishlistItem) => void;
  removeFromWishlist: (id: string) => void;
  isInWishlist: (id: string) => boolean;
  wishlistCount: number;
}

const WishlistContext = createContext<WishlistContextType | undefined>(undefined);

export const WishlistProvider = ({ children }: { children: ReactNode }) => {
  const { currentUser, loading } = useAuth();
  const [isCloudSynced, setIsCloudSynced] = useState(false);

  const [wishlistItems, setWishlistItems] = useState<WishlistItem[]>(() => {
    try {
      const saved = localStorage.getItem('alangaram_wishlist');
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
        setWishlistItems([]);
        try {
          localStorage.removeItem('alangaram_wishlist');
          localStorage.removeItem('alangaram_guest_wishlist');
        } catch {}
      }

      prevUidRef.current = currentUid;
    }
  }, [currentUser, loading]);

  // 1. Initial Sync when user logs in
  useEffect(() => {
    let cancelled = false;
    let retried = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const syncWithCloud = async () => {
      if (currentUser) {
        const syncUid = currentUser.uid;
        try {
          const userRef = doc(db, 'users', syncUid);
          const snap = await getDoc(userRef);

          // If auth user changed while the sync was in flight, ignore the result
          if (cancelled || auth.currentUser?.uid !== syncUid) {
            return;
          }

          // Cloud copy is the source of truth
          const cloudData: WishlistItem[] = snap.exists() ? (snap.data().wishlist || []) : [];

          // Add only items that were added while logged out (guest session)
          let guestWishlist: WishlistItem[] = [];
          try {
            guestWishlist = JSON.parse(localStorage.getItem('alangaram_guest_wishlist') || '[]');
          } catch {
            guestWishlist = [];
          }

          // Clear guest session wishlist additions once merged
          try {
            localStorage.removeItem('alangaram_guest_wishlist');
          } catch {}

          if (cancelled || auth.currentUser?.uid !== syncUid) {
            return;
          }

          setWishlistItems(prev => {
            const merged: WishlistItem[] = cloudData.map(item => ({ ...item }));
            const fallbackGuest = guestWishlist.length > 0 ? guestWishlist : (prevUidRef.current === null ? prev : []);
            fallbackGuest.forEach((guestItem: WishlistItem) => {
              if (!merged.find(c => c.id === guestItem.id)) {
                merged.push(guestItem);
              }
            });
            return merged;
          });
          setIsCloudSynced(true);
        } catch (error) {
          console.error("Error syncing wishlist with cloud:", error);
          if (!retried && !cancelled) {
            retried = true;
            retryTimer = setTimeout(syncWithCloud, 3000);
          }
        }
      } else {
        setIsCloudSynced(false);
      }
    };
    syncWithCloud();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [currentUser]);

  // Cross-tab wishlist synchronization
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'alangaram_wishlist' || e.key === null) {
        try {
          setWishlistItems(e.newValue ? JSON.parse(e.newValue) : []);
        } catch {}
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // 2. Save changes to both LocalStorage and Cloud (if logged in & synced)
  useEffect(() => {
    try {
      localStorage.setItem('alangaram_wishlist', JSON.stringify(wishlistItems));
    } catch {}
    if (currentUser && isCloudSynced) {
      setDoc(doc(db, 'users', currentUser.uid), { wishlist: wishlistItems }, { merge: true }).catch(err => {
        console.error("Failed to save wishlist to cloud:", err);
      });
    }
  }, [wishlistItems, currentUser, isCloudSynced]);

  const addToWishlist = (item: WishlistItem) => {
    if (!currentUser) {
      try {
        const guestWishlist: WishlistItem[] = JSON.parse(localStorage.getItem('alangaram_guest_wishlist') || '[]');
        if (!guestWishlist.find(i => i.id === item.id)) {
          guestWishlist.push(item);
          localStorage.setItem('alangaram_guest_wishlist', JSON.stringify(guestWishlist));
        }
      } catch {}
    }
    setWishlistItems(prev => {
      if (prev.find(i => i.id === item.id)) return prev;
      return [...prev, item];
    });
  };

  const removeFromWishlist = (id: string) => {
    if (!currentUser) {
      try {
        const guestWishlist: WishlistItem[] = JSON.parse(localStorage.getItem('alangaram_guest_wishlist') || '[]');
        const updated = guestWishlist.filter(item => item.id !== id);
        localStorage.setItem('alangaram_guest_wishlist', JSON.stringify(updated));
      } catch {}
    }
    setWishlistItems(prev => prev.filter(item => item.id !== id));
  };

  const isInWishlist = (id: string) => {
    return wishlistItems.some(item => item.id === id);
  };

  return (
    <WishlistContext.Provider value={{ 
      wishlistItems, 
      addToWishlist, 
      removeFromWishlist, 
      isInWishlist,
      wishlistCount: wishlistItems.length
    }}>
      {children}
    </WishlistContext.Provider>
  );
};

export const useWishlist = () => {
  const context = useContext(WishlistContext);
  if (context === undefined) {
    throw new Error('useWishlist must be used within a WishlistProvider');
  }
  return context;
};
