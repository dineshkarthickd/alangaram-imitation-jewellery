import { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { collection, getDocs, query, orderBy } from 'firebase/firestore';
import { db } from '../config/firebase';
import { Loader2, Heart, ChevronDown } from 'lucide-react';

const Products = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const categoryParam = searchParams.get('category') || 'all';
  
  const activeCategory = categoryParam;
  const { addToCart } = useCart();
  const { addToWishlist, removeFromWishlist, isInWishlist } = useWishlist();
  
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [subCategoryFilter, setSubCategoryFilter] = useState('All Types');
  const [isSubCategoryDropdownOpen, setIsSubCategoryDropdownOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(16);

  // Fetch real products from Firebase
  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const q = query(collection(db, 'products'), orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      const liveProducts = snap.docs
        .map(doc => ({ id: doc.id, ...doc.data() }))
        .filter((p: any) => !p.archived);
      setProducts(liveProducts);
    } catch (error) {
      console.error("Failed to fetch products", error);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    setSubCategoryFilter('All Types');
    setVisibleCount(16);
    setIsSubCategoryDropdownOpen(false);
  }, [categoryParam]);

  const handleCategoryChange = (cat: string) => {
    setSearchParams(cat === 'all' ? {} : { category: cat });
  };

  const filteredProducts = products.filter(p => {
    const matchesCategory = activeCategory === 'all' || (p.category && p.category.toLowerCase() === activeCategory.toLowerCase());
    const matchesSub = subCategoryFilter === 'All Types' || (p.subcategories && p.subcategories.includes(subCategoryFilter));
    return matchesCategory && matchesSub;
  });

  const visibleProducts = filteredProducts.slice(0, visibleCount);

  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && visibleCount < filteredProducts.length) {
          setVisibleCount((prev) => prev + 16);
        }
      },
      { threshold: 0.1 }
    );

    if (loadMoreRef.current) {
      observer.observe(loadMoreRef.current);
    }

    return () => observer.disconnect();
  }, [visibleCount, filteredProducts.length]);

  return (
    <div className="pt-24 md:pt-32 pb-16 md:pb-24 px-4 md:px-12 lg:px-20 max-w-[1400px] mx-auto min-h-screen">
      
      {/* HEADER */}
      <div className="text-center mb-6 md:mb-16">
        <h1 className="text-2xl md:text-5xl font-serif text-charcoal mb-2.5 md:mb-6">Our Collections</h1>
        <p className="text-[12px] md:text-base text-charcoal/70 max-w-2xl mx-auto font-light leading-relaxed px-2 md:px-0">
          Explore our exquisite range of handcrafted jewellery. From the enduring elegance of forming pieces to the trendy allure of imitation, gold plating, and exclusive combo sets.
        </p>
      </div>

      {/* FILTERS */}
      <div className="flex flex-col items-center gap-6 mb-8 md:mb-16">
        <div className="flex flex-wrap justify-center gap-2 md:gap-6 px-1 md:px-0">
          <button 
            onClick={() => handleCategoryChange('all')}
            className={`px-3 py-1.5 md:px-8 md:py-3 rounded-full transition-all duration-300 font-medium tracking-widest text-[11px] md:text-[13px] uppercase ${activeCategory === 'all' ? 'bg-charcoal text-white shadow-md' : 'bg-white/40 text-charcoal/60 hover:bg-white hover:text-charcoal hover:shadow-sm'}`}
          >
            All Pieces
          </button>
          <button 
            onClick={() => handleCategoryChange('forming')}
            className={`px-3 py-1.5 md:px-8 md:py-3 rounded-full transition-all duration-300 font-medium tracking-widest text-[11px] md:text-[13px] uppercase ${activeCategory === 'forming' ? 'bg-charcoal text-white shadow-md' : 'bg-white/40 text-charcoal/60 hover:bg-white hover:text-charcoal hover:shadow-sm'}`}
          >
            Forming Jewellery
          </button>
          <button 
            onClick={() => handleCategoryChange('imitation')}
            className={`px-3 py-1.5 md:px-8 md:py-3 rounded-full transition-all duration-300 font-medium tracking-widest text-[11px] md:text-[13px] uppercase ${activeCategory === 'imitation' ? 'bg-charcoal text-white shadow-md' : 'bg-white/40 text-charcoal/60 hover:bg-white hover:text-charcoal hover:shadow-sm'}`}
          >
            Imitation Jewellery
          </button>
                      <button 
              onClick={() => handleCategoryChange('Gold Plating')}
              className={`px-3 py-1.5 md:px-8 md:py-3 rounded-full transition-all duration-300 font-medium tracking-widest text-[11px] md:text-[13px] uppercase ${activeCategory === 'Gold Plating' ? 'bg-charcoal text-white shadow-md' : 'bg-white/40 text-charcoal/60 hover:bg-white hover:text-charcoal hover:shadow-sm'}`}
            >
              Gold Plating Jewellery
            </button>
<button 
            onClick={() => handleCategoryChange('combo')}
            className={`px-3 py-1.5 md:px-8 md:py-3 rounded-full transition-all duration-300 font-medium tracking-widest text-[11px] md:text-[13px] uppercase ${activeCategory === 'combo' ? 'bg-charcoal text-white shadow-md' : 'bg-white/40 text-charcoal/60 hover:bg-white hover:text-charcoal hover:shadow-sm'}`}
          >
            Combo Jewellery
          </button>
        </div>

        {/* Custom Subcategory Dropdown */}
        <div 
          tabIndex={-1}
          className="relative z-30 w-[200px]"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsSubCategoryDropdownOpen(false);
            }
          }}
        >
          <button 
            type="button"
            aria-expanded={isSubCategoryDropdownOpen}
            onClick={() => setIsSubCategoryDropdownOpen(!isSubCategoryDropdownOpen)}
            className={`w-full text-[11px] md:text-sm bg-white/60 backdrop-blur-md border ${isSubCategoryDropdownOpen ? 'border-[#C4A47C]' : 'border-charcoal/20'} rounded-full px-4 py-2 md:py-2.5 outline-none cursor-pointer flex justify-between items-center transition-all hover:border-charcoal/40 shadow-sm`}
          >
            <span className="text-charcoal font-medium">
              {subCategoryFilter === 'All Types' ? 'Filter by Type' : subCategoryFilter}
            </span>
            <ChevronDown size={16} className={`text-charcoal/50 transition-transform ${isSubCategoryDropdownOpen ? 'rotate-180' : ''}`} />
          </button>
          
          {isSubCategoryDropdownOpen && (
            <div className="absolute top-full left-0 right-0 mt-2 bg-white/95 backdrop-blur-xl border border-charcoal/10 rounded-xl shadow-xl overflow-hidden animate-fade-in origin-top">
              {['All Types', 'Chain', 'Necklace', 'Earrings', 'Bangle', 'Kolusu (payal)'].map(type => (
                <button 
                  type="button"
                  key={type} 
                  onClick={() => {
                    setSubCategoryFilter(type);
                    setVisibleCount(16);
                    setIsSubCategoryDropdownOpen(false);
                  }}
                  className={`w-full text-left px-4 py-2.5 md:py-3 text-[11px] md:text-sm cursor-pointer transition-colors ${subCategoryFilter === type ? 'bg-[#C4A47C]/10 font-medium text-[#C4A47C]' : 'text-charcoal/80 hover:bg-cream'}`}
                >
                  {type === 'All Types' ? 'All Types' : type}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* LOADING STATE */}
      {loading && (
        <div className="flex flex-col items-center justify-center py-10 md:py-20">
          <Loader2 className="w-8 h-8 md:w-10 md:h-10 animate-spin text-[#C4A47C] mb-4" />
          <p className="text-charcoal/60 font-serif text-sm md:text-lg tracking-widest uppercase">Loading Collection...</p>
        </div>
      )}

      {/* ERROR STATE */}
      {!loading && loadError && (
        <div className="text-center py-10 md:py-20 text-charcoal/70 flex flex-col items-center gap-4">
          <p className="font-serif text-xl">Couldn't load products.</p>
          <button
            type="button"
            onClick={fetchProducts}
            className="btn-luxury btn-luxury-dark px-6 py-2.5 text-xs"
          >
            Retry
          </button>
        </div>
      )}

      {/* PRODUCT GRID */}
      {!loading && !loadError && (
        <div key={activeCategory} className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-10 md:gap-x-8 md:gap-y-16 animate-page-fade">
          {visibleProducts.map(product => {
            const hasStock = product.stock > 0;
            
            return (
            <div key={product.id} className="group flex flex-col">
              <div className="relative aspect-[3/4] overflow-hidden bg-[#FAF8F5] mb-6 rounded-lg shadow-sm group-hover:shadow-md transition-shadow">
                <Link to={`/product/${product.id}`} className="block w-full h-full cursor-pointer" aria-label={product.name}>
                  {/* Main Image */}
                  <img 
                    src={product.images[0]} 
                    alt={product.name} 
                    className={`absolute inset-0 w-full h-full object-cover md:mix-blend-multiply transition-all duration-700 ${product.images.length > 1 ? 'group-hover:opacity-0' : 'group-hover:scale-105'}`}
                    loading="lazy"
                  />
                  {/* Model Image (On Hover) */}
                  {product.images.length > 1 && (
                    <img 
                      src={product.images[1]} 
                      alt={`${product.name} worn`} 
                      className="absolute inset-0 w-full h-full object-cover md:mix-blend-multiply opacity-0 transition-all duration-700 group-hover:opacity-100 group-hover:scale-105"
                      loading="lazy"
                    />
                  )}
                  
                  <div className="absolute inset-0 bg-black/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                </Link>
                
                {/* Wishlist Button */}
                <button 
                  type="button"
                  onClick={() => {
                    if (isInWishlist(product.id)) {
                      removeFromWishlist(product.id);
                    } else {
                      addToWishlist({
                        id: product.id,
                        name: product.name,
                        price: `₹ ${product.finalPrice}`,
                        image: product.images[0],
                        basePrice: `₹ ${product.basePrice}`,
                        hasOffer: product.hasOffer,
                        offerPercentage: product.offerPercentage,
                        stock: product.stock,
                        sizes: product.sizes
                      });
                    }
                  }}
                  className="absolute top-3 left-3 bg-white/80 backdrop-blur-md p-1.5 md:p-2 rounded-full text-charcoal/60 hover:text-red-500 hover:bg-white transition-all shadow-sm z-20"
                  aria-label={isInWishlist(product.id) ? 'Remove from wishlist' : 'Add to wishlist'}
                  aria-pressed={isInWishlist(product.id)}
                >
                  <Heart size={16} className={isInWishlist(product.id) ? "fill-red-500 text-red-500" : ""} />
                </button>
                
                {/* Badges container */}
                <div className="absolute top-4 right-4 flex flex-col gap-2 items-end z-10 pointer-events-none">
                  {!hasStock && (
                    <div className="bg-red-900/90 text-white text-[11px] font-bold tracking-[0.2em] px-2.5 py-1 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                      OUT OF STOCK
                    </div>
                  )}
                  {hasStock && product.hasOffer && (
                    <div className="bg-[#C4A47C] text-white text-[11px] font-bold tracking-[0.2em] px-2.5 py-1 uppercase rounded-sm shadow-sm backdrop-blur-sm">
                      {product.offerPercentage}% OFF
                    </div>
                  )}
                </div>
                
                {/* Quick Add Button */}
                {hasStock && (
                  <div className="absolute bottom-3 md:bottom-4 left-1/2 -translate-x-1/2 translate-y-0 opacity-100 md:translate-y-4 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 transition-all duration-500 w-[90%] md:w-[85%]">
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
                      className="btn-luxury btn-luxury-dark w-full bg-white/90 backdrop-blur-md py-2 md:py-3.5 text-[11px] md:text-xs shadow-md"
                    >
                      ADD TO CART
                    </button>
                  </div>
                )}
              </div>
              
              <Link to={`/product/${product.id}`} className="flex flex-col items-center text-center px-1 md:px-0">
                <h3 className="font-serif text-[14px] md:text-lg text-charcoal mb-1 md:mb-2 leading-snug">{product.name}</h3>
                <div className="flex items-center gap-2 md:gap-3">
                  {product.hasOffer && (
                    <span className="text-charcoal/40 text-[11px] md:text-[13px] line-through">₹ {product.basePrice}</span>
                  )}
                  <p className="text-[#C4A47C] font-semibold text-[13px] md:text-[15px] tracking-wide">₹ {product.finalPrice}</p>
                </div>
              </Link>
            </div>
            );
          })}
        </div>
      )}

      {/* INFINITE SCROLL OBSERVER */}
      {!loading && (
        <div ref={loadMoreRef} className="h-10 w-full mt-8 flex justify-center items-center">
          {visibleCount < filteredProducts.length && (
            <Loader2 className="animate-spin text-[#C4A47C] w-6 h-6 opacity-50" />
          )}
        </div>
      )}

      {!loading && !loadError && filteredProducts.length === 0 && (
        <div key={`empty-${activeCategory}`} className="text-center py-10 md:py-20 text-charcoal/50 font-serif text-xl animate-page-fade flex flex-col items-center">
          <div className="mb-4 md:mb-6">
            <img 
              src="/Mock-Images/logo.webp" 
              alt="No products" 
              className="w-16 md:w-20 h-auto object-contain opacity-100"
            />
          </div>
          <p>No products found in this category.</p>
        </div>
      )}

    </div>
  );
};

export default Products;
