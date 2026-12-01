import { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, useNavigationType } from 'react-router-dom';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { setLenisInstance } from './utils/scrollLock';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import WhatsAppButton from './components/WhatsAppButton';
import Home from './pages/Home';
import Products from './pages/Products';
import ProductDetail from './pages/ProductDetail';
import Preloader from './components/Preloader';
import Cart from './pages/Cart';
import AdminDashboard from './pages/AdminDashboard';
import { CartProvider } from './context/CartContext';
import { AuthProvider } from './context/AuthContext';
import { WishlistProvider } from './context/WishlistContext';
import Checkout from './pages/Checkout';
import MyOrders from './pages/MyOrders';
import Wishlist from './pages/Wishlist';
import Contact from './pages/Contact';
import Terms from './pages/Terms';
import Privacy from './pages/Privacy';
import Refunds from './pages/Refunds';
import Shipping from './pages/Shipping';
import NotFound from './pages/NotFound';

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Alangaram | Imitation Jewellery',
  '/cart': 'Shopping Bag | Alangaram Imitation Jewellery',
  '/checkout': 'Checkout | Alangaram Imitation Jewellery',
  '/my-orders': 'My Orders | Alangaram Imitation Jewellery',
  '/wishlist': 'Wishlist | Alangaram Imitation Jewellery',
  '/admin': 'Admin Dashboard | Alangaram Imitation Jewellery',
  '/contact': 'Contact Us | Alangaram Imitation Jewellery',
  '/terms': 'Terms of Service | Alangaram Imitation Jewellery',
  '/privacy': 'Privacy Policy | Alangaram Imitation Jewellery',
  '/refunds': 'Refund & Cancellation Policy | Alangaram Imitation Jewellery',
  '/shipping': 'Shipping Policy | Alangaram Imitation Jewellery',
};

const SITE_ORIGIN = 'https://alangaramimitationjewellery.vercel.app';

const toTitleCase = (value: string) =>
  value.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());

const RouteTitle = () => {
  const { pathname, search } = useLocation();
  useEffect(() => {
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    const category = pathname === '/products'
      ? (new URLSearchParams(search).get('category')?.trim().toLowerCase() || '')
      : '';
    canonical.href = category && category !== 'all'
      ? `${SITE_ORIGIN}/products?category=${encodeURIComponent(category)}`
      : `${SITE_ORIGIN}${pathname}`;

    if (pathname === '/products') {
      document.title = category && category.toLowerCase() !== 'all'
        ? `${toTitleCase(category)} | Alangaram Imitation Jewellery`
        : 'All Jewellery | Alangaram Imitation Jewellery';
      return;
    }
    if (pathname.startsWith('/product/')) {
      document.title = 'Product | Alangaram Imitation Jewellery';
      return;
    }
    document.title = ROUTE_TITLES[pathname] || 'Page Not Found | Alangaram Imitation Jewellery';
  }, [pathname, search]);
  return null;
};

const ScrollToTop = () => {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  useEffect(() => {
    if (navigationType === 'POP') return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pathname, navigationType]);
  return null;
};

const PageTransition = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  return (
    <div key={location.pathname} className="animate-page-fade w-full min-w-0 flex-grow flex flex-col">
      {children}
    </div>
  );
};

function App() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Initialize Smooth Scrolling globally
  useEffect(() => {
    const isMobile = window.innerWidth <= 768 || window.matchMedia("(pointer: coarse)").matches;
    if (isMobile) return; // Let native buttery smooth scroll handle mobile devices

    const lenis = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
    });
    setLenisInstance(lenis);

    let rafId: number;
    function raf(time: number) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }
    rafId = requestAnimationFrame(raf);
    return () => {
      cancelAnimationFrame(rafId);
      setLenisInstance(null);
      lenis.destroy();
    };
  }, []);

  return (
    <AuthProvider>
      <WishlistProvider>
        <CartProvider>
          <Router>
            <Preloader />
            <RouteTitle />
            <ScrollToTop />
            <div className="min-h-screen w-full min-w-0 overflow-x-hidden font-sans flex flex-col relative bg-gradient-to-br from-[#FCF1E6] via-[#FDFBF7] to-[#DFEEE8]">
              {/* Fixed Background Botanical Watermarks */}
              <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
                {/* Top Right Branch */}
                <svg className="absolute -top-32 -right-32 w-[600px] h-[600px] text-[#A69075] opacity-[0.05] transform rotate-12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="0.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22S12 12 12 2M12 12C12 12 18 6 22 6C22 6 20 16 12 16M12 18C12 18 6 12 2 12C2 12 4 22 12 22M12 6C12 6 8 2 3 2C3 2 1 9 12 9" />
                </svg>
                {/* Bottom Left Branch */}
                <svg className="absolute -bottom-48 -left-40 w-[800px] h-[800px] text-[#A69075] opacity-[0.05] transform -rotate-45" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="0.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22S12 12 12 2M12 12C12 12 18 6 22 6C22 6 20 16 12 16M12 18C12 18 6 12 2 12C2 12 4 22 12 22M12 6C12 6 8 2 3 2C3 2 1 9 12 9" />
                </svg>
              </div>

              <div className="relative z-10 w-full min-w-0 flex flex-col flex-grow">
                <Navbar onMobileMenuOpenChange={setIsMobileMenuOpen} />

                <main className="flex-grow w-full min-w-0 flex flex-col">
                  <PageTransition>
                    <Routes>
                      <Route path="/" element={<Home />} />
                      <Route path="/products" element={<Products />} />
                      <Route path="/product/:id" element={<ProductDetail />} />
                      <Route path="/cart" element={<Cart />} />
                      <Route path="/checkout" element={<Checkout />} />
                      <Route path="/my-orders" element={<MyOrders />} />
                      <Route path="/wishlist" element={<Wishlist />} />
                      <Route path="/admin" element={<AdminDashboard />} />
                      <Route path="/contact" element={<Contact />} />
                      <Route path="/terms" element={<Terms />} />
                      <Route path="/privacy" element={<Privacy />} />
                      <Route path="/refunds" element={<Refunds />} />
                      <Route path="/shipping" element={<Shipping />} />
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                  </PageTransition>
                </main>

                <Footer />
                <WhatsAppButton hideOnMobile={isMobileMenuOpen} />
              </div>
            </div>
          </Router>
        </CartProvider>
      </WishlistProvider>
    </AuthProvider>
  );
}

export default App;
