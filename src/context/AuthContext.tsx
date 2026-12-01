import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { 
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  getAdditionalUserInfo
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, googleProvider, db } from '../config/firebase';
import { lockScroll, unlockScroll } from '../utils/scrollLock';

interface AuthContextType {
  currentUser: User | null;
  loading: boolean;
  isAdmin: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

const resolveAdminStatus = async (user: User): Promise<boolean> => {
  try {
    const docSnap = await getDoc(doc(db, 'settings', 'admins'));
    if (docSnap.exists() && docSnap.data().emails) {
      const emails: string[] = docSnap.data().emails;
      const lowerEmails = emails.map(e => String(e).toLowerCase());
      const userEmail = user.email ? user.email.toLowerCase() : '';
      return Boolean(userEmail && lowerEmails.includes(userEmail));
    }
    return false;
  } catch {
    return false;
  }
};

const INACTIVITY_LIMIT_MS = 6 * 60 * 60 * 1000;
const LAST_ACTIVE_KEY = 'alangaram_last_active';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  const [isWelcomeMounted, setIsWelcomeMounted] = useState(false);
  const [isWelcomeVisible, setIsWelcomeVisible] = useState(false);
  const [welcomeName, setWelcomeName] = useState("");
  const [isNewUser, setIsNewUser] = useState(false);
  const welcomeButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastActiveWriteRef = useRef<number>(0);

  // Standard Popup Login - fixed by vercel.json COOP headers
  const signInWithGoogle = async () => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        try {
          localStorage.setItem(LAST_ACTIVE_KEY, Date.now().toString());
        } catch {}
        const additionalInfo = getAdditionalUserInfo(result);
        setIsNewUser(!!additionalInfo?.isNewUser);
        setWelcomeName(result.user.displayName?.split(' ')[0] || "there");
        setIsWelcomeMounted(true);
        setTimeout(() => setIsWelcomeVisible(true), 10);
      }
    } catch (error: any) {
      if (error?.code !== 'auth/popup-closed-by-user') {
        console.error('Error signing in with Google:', error);
      }
      throw error;
    }
  };

  const closeWelcome = useCallback(() => {
    setIsWelcomeVisible(false);
    setTimeout(() => setIsWelcomeMounted(false), 500);
  }, []);

  useEffect(() => {
    if (!isWelcomeMounted || !isWelcomeVisible) return;
    lockScroll();
    welcomeButtonRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeWelcome();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unlockScroll();
    };
  }, [isWelcomeMounted, isWelcomeVisible, closeWelcome]);

  const signOut = async () => {
    try {
      try {
        localStorage.removeItem(LAST_ACTIVE_KEY);
      } catch {}
      await firebaseSignOut(auth);
    } catch (error) {
      console.error('Error signing out:', error);
      throw error;
    }
  };

  // Auto-logout after 6 hours of inactivity (check BEFORE refreshing on mount/login)
  useEffect(() => {
    if (!currentUser) return;

    try {
      const storedLastActive = parseInt(localStorage.getItem(LAST_ACTIVE_KEY) || '0', 10);
      if (storedLastActive > 0 && Date.now() - storedLastActive > INACTIVITY_LIMIT_MS) {
        localStorage.removeItem(LAST_ACTIVE_KEY);
        firebaseSignOut(auth);
        return;
      }
    } catch {}

    const updateActivity = (force = false) => {
      const now = Date.now();
      if (!force && now - lastActiveWriteRef.current < 60 * 1000) return;
      lastActiveWriteRef.current = now;
      try {
        localStorage.setItem(LAST_ACTIVE_KEY, now.toString());
      } catch {}
    };

    const handleActivity = () => updateActivity(false);
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach(e => window.addEventListener(e, handleActivity, { passive: true }));
    updateActivity(true);

    const interval = setInterval(() => {
      try {
        const lastActive = parseInt(localStorage.getItem(LAST_ACTIVE_KEY) || '0', 10);
        if (lastActive > 0 && Date.now() - lastActive > INACTIVITY_LIMIT_MS) {
          localStorage.removeItem(LAST_ACTIVE_KEY);
          firebaseSignOut(auth);
        }
      } catch {}
    }, 60 * 1000);

    return () => {
      events.forEach(e => window.removeEventListener(e, handleActivity));
      clearInterval(interval);
    };
  }, [currentUser]);

  // Auth state listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      if (!user) {
        try {
          localStorage.removeItem(LAST_ACTIVE_KEY);
        } catch {}
        setIsAdmin(false);
      } else if (user.email) {
        const adminStatus = await resolveAdminStatus(user);
        if (auth.currentUser?.uid !== user.uid) {
          return;
        }
        setIsAdmin(adminStatus);
      } else {
        setIsAdmin(false);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  return (
    <AuthContext.Provider value={{ currentUser, loading, isAdmin, signInWithGoogle, signOut }}>
      {children}
      {isWelcomeMounted && (
        <div 
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-modal-title"
          className={`fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4 transition-opacity duration-500 ease-in-out ${isWelcomeVisible ? 'opacity-100' : 'opacity-0'}`}
        >
          <div 
            className={`bg-[#FAF8F5] p-8 md:p-10 rounded-2xl shadow-2xl max-w-sm w-full text-center border border-charcoal/10 relative flex flex-col items-center transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${isWelcomeVisible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-8 scale-95'}`}
          >
            <div className="w-16 h-16 md:w-20 md:h-20 bg-cream rounded-full border border-charcoal/10 shadow-sm overflow-hidden mb-4 md:mb-5">
              <img 
                src="/Mock-Images/logo.webp" 
                alt="Alangaram Logo" 
                className="w-full h-full object-contain p-3"
              />
            </div>
            <h2 id="welcome-modal-title" className="font-serif text-2xl md:text-3xl text-charcoal mb-2">
              {isNewUser ? 'Welcome' : 'Welcome back'}, {welcomeName}!
            </h2>
            <p className="text-charcoal/70 text-[13px] md:text-sm mb-6 md:mb-8 font-light">
              {isNewUser 
                ? "We are delighted to have you. Enjoy a seamless experience as your wishlist and cart are saved to your account."
                : "It is wonderful to see you again. Your wishlist and cart are saved to your account and ready for you."}
            </p>
            <button 
              ref={welcomeButtonRef}
              onClick={closeWelcome}
              className="btn-luxury btn-luxury-solid w-full py-2.5 md:py-3.5 text-xs md:text-sm"
            >
              Okay, let's explore
            </button>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
};
