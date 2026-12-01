import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ShoppingBag, ArrowLeft, Loader2, Star, Heart } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import ImageMagnifier from '../components/ImageMagnifier';
import ReviewSection from '../components/ReviewSection';
import { doc, getDoc, collection, query, where, limit, getDocs } from 'firebase/firestore';
import { db } from '../config/firebase';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Pagination } from 'swiper/modules';
import 'swiper/css';
import 'swiper/css/pagination';

const parseReviewTime = (createdAt: any): number => {
  if (!createdAt) return 0;
  if (typeof createdAt.toDate === 'function') {
    return createdAt.toDate().getTime();
  }
  if (createdAt instanceof Date) {
    return createdAt.getTime();
  }
  if (typeof createdAt.seconds === 'number') {
    return createdAt.seconds * 1000;
  }
  const t = new Date(createdAt).getTime();
  return isNaN(t) ? 0 : t;
};

const ProductDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { addToWishlist, removeFromWishlist, isInWishlist } = useWishlist();
  
  const [product, setProduct] = useState<any>(null);
  const [relatedProducts, setRelatedProducts] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState<string>('');

  useEffect(() => {
    if (product?.name) {
      document.title = `${product.name} | Alangaram Imitation Jewellery`;
    }
  }, [product?.name]);

  const fetchProductData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadError(false);
    try {
      const docRef = doc(db, 'products', id);
      const docSnap = await getDoc(docRef);
      
      if (docSnap.exists() && !docSnap.data()?.archived) {
        const data = { id: docSnap.id, ...docSnap.data() } as any;
        setProduct(data);
        setSelectedImage(data.images[0]);
        if (data.sizes && data.sizes.length > 0) {
          setSelectedSize(data.sizes[0]);
        } else {
          setSelectedSize('');
        }

        // Fetch related products
        const qRel = query(collection(db, 'products'), where('category', '==', data.category), limit(8));
        const relSnap = await getDocs(qRel);
        setRelatedProducts(
          relSnap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .filter((p: any) => p.id !== data.id && !p.archived)
            .slice(0, 4)
        );
          
        // Fetch reviews (excluding hidden reviews)
        const revSnap = await getDocs(collection(db, 'products', id, 'reviews'));
        const sortedReviews = revSnap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter((r: any) => !r.isHidden)
          .sort((a: any, b: any) => parseReviewTime(b.createdAt) - parseReviewTime(a.createdAt));
        setReviews(sortedReviews);
      } else {
        setProduct(null);
      }
    } catch (error) {
      console.error("Error fetching product:", error);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    window.scrollTo(0, 0);
    fetchProductData();
  }, [fetchProductData]);

  const refreshReviews = async () => {
    try {
      const revSnap = await getDocs(collection(db, 'products', id!, 'reviews'));
      const sortedReviews = revSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter((r: any) => !r.isHidden)
        .sort((a: any, b: any) => parseReviewTime(b.createdAt) - parseReviewTime(a.createdAt));
      setReviews(sortedReviews);
    } catch (error) {
      console.error("Error refreshing reviews:", error);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-charcoal">
        <Loader2 className="w-10 h-10 animate-spin text-[#C4A47C] mb-4" />
        <h2 className="font-serif text-xl uppercase tracking-widest text-charcoal/50">Loading Masterpiece</h2>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center text-charcoal gap-4">
        <h2 className="font-serif text-2xl">Couldn&apos;t load this product</h2>
        <button
          type="button"
          onClick={fetchProductData}
          className="btn-luxury btn-luxury-dark px-6 py-2.5 text-xs"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center text-charcoal">
        <h2 className="font-serif text-3xl mb-4">Product Not Found</h2>
        <button onClick={() => navigate('/products')} className="text-sm underline uppercase tracking-widest hover:text-black">Return to Gallery</button>
      </div>
    );
  }

  const hasStock = product.stock > 0;

  return (
    <div className="pt-24 md:pt-32 pb-16 md:pb-24 px-4 md:px-8 w-full max-w-full md:max-w-6xl mx-auto min-h-screen min-w-0 overflow-hidden md:overflow-visible">
      <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-xs md:text-sm uppercase tracking-widest text-charcoal/60 hover:text-charcoal transition-colors mb-6 md:mb-10 group">
        <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" /> Back
      </button>
      
      <div className="flex flex-col md:flex-row gap-6 md:gap-12 lg:gap-16 items-start w-full min-w-0">
        {/* MOBILE: Swipeable Gallery */}
        <div className="block md:hidden w-full relative min-w-0 px-2 md:px-0">
          <Swiper
            modules={[Pagination]}
            pagination={{ clickable: true }}
            className="w-full rounded-2xl overflow-hidden shadow-md aspect-[4/5] bg-[#FAF8F5]"
          >
            {product.images.map((img: string, idx: number) => (
              <SwiperSlide key={idx} className="flex items-center justify-center p-2">
                <div className="relative w-full h-full bg-[#FAF8F5] rounded-xl overflow-hidden">
                  <img 
                    src={img} 
                    alt={`${product.name} view ${idx + 1}`} 
                    className="w-full h-full object-contain mix-blend-multiply"
                  />
                  {!hasStock && (
                    <div className="absolute top-3 left-3 bg-red-900/90 text-white text-[11px] font-bold tracking-[0.2em] px-2 py-1 uppercase rounded-sm z-10 shadow-sm backdrop-blur-sm">
                      OUT OF STOCK
                    </div>
                  )}
                  {hasStock && product.hasOffer && (
                    <div className="absolute top-3 left-3 bg-[#C4A47C] text-white text-[11px] font-bold tracking-[0.2em] px-2 py-1 uppercase rounded-sm z-10 shadow-sm backdrop-blur-sm">
                      {product.offerPercentage}% OFF
                    </div>
                  )}
                </div>
              </SwiperSlide>
            ))}
          </Swiper>
        </div>

        {/* DESKTOP: Image Gallery Side */}
        <div className="hidden md:flex w-full md:w-1/2 lg:w-[45%] flex-row gap-6 justify-start">
          {/* Thumbnails */}
          <div data-lenis-prevent className="flex flex-col gap-3 w-[85px] overflow-y-auto no-scrollbar">
            {product.images.map((img: string, idx: number) => (
              <button 
                key={idx}
                onClick={() => {
                  setSelectedImage(img);
                }}
                className={`w-full flex-shrink-0 aspect-[4/5] rounded-lg overflow-hidden border transition-all duration-300 ${
                  selectedImage === img ? 'border-charcoal opacity-100 shadow-md' : 'border-transparent opacity-50 hover:opacity-100'
                }`}
              >
                <img 
                  src={img} 
                  alt={`${product.name} view ${idx + 1}`} 
                  className="w-full h-full object-cover mix-blend-multiply bg-[#FAF8F5]"
                />
              </button>
            ))}
          </div>

          {/* Main Image */}
          <div className="block w-full">
            <div className="relative aspect-[3/4] rounded-xl overflow-hidden shadow-sm bg-[#FAF8F5]">
              {selectedImage && <ImageMagnifier src={selectedImage} alt={product.name} />}
              {!hasStock && (
                <div className="absolute top-4 left-4 bg-red-900/90 text-white text-[11px] font-bold tracking-[0.2em] px-3 py-1.5 uppercase rounded-sm z-10 shadow-sm backdrop-blur-sm">
                  OUT OF STOCK
                </div>
              )}
              {hasStock && product.hasOffer && (
                <div className="absolute top-4 left-4 bg-[#C4A47C] text-white text-[11px] font-bold tracking-[0.2em] px-3 py-1.5 uppercase rounded-sm z-10 shadow-sm backdrop-blur-sm">
                  {product.offerPercentage}% OFF
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Product Info Side */}
        <div className="w-full md:w-1/2 lg:w-[45%] flex flex-col pt-0 md:pt-8 min-w-0 overflow-hidden">
          <p className="text-[11px] md:text-sm tracking-widest text-charcoal/50 uppercase mb-2 md:mb-3 flex items-center justify-between">
            {product.category} Jewellery
            <span className="font-mono text-[11px] md:text-xs">{product.productId}</span>
          </p>
          <h1 className="text-[20px] md:text-4xl lg:text-5xl font-serif text-charcoal mb-2 md:mb-3 leading-tight">{product.name}</h1>
          
          {/* Average Rating Display */}
          {reviews.length > 0 && (
            <div className="flex items-center gap-1 md:gap-2 mb-3 md:mb-4">
              <div className="flex">
                {[...Array(5)].map((_, i) => {
                  const avg = reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
                  return <Star key={i} size={16} className={`w-[12px] h-[12px] md:w-[16px] md:h-[16px] ${i < Math.round(avg) ? 'text-[#C4A47C] fill-[#C4A47C]' : 'text-charcoal/20'}`} />
                })}
              </div>
              <span className="text-[11px] md:text-sm text-charcoal/60">({reviews.length} {reviews.length === 1 ? 'review' : 'reviews'})</span>
            </div>
          )}

          <div className="flex items-center gap-3 md:gap-4 mb-4 md:mb-6">
            <p className="text-[18px] md:text-3xl font-medium text-[#C4A47C]">₹ {product.finalPrice}</p>
            {product.hasOffer && (
              <p className="text-[13px] md:text-xl text-charcoal/30 line-through">₹ {product.basePrice}</p>
            )}
          </div>
          
          <div className="h-[1px] w-full bg-charcoal/10 mb-4 md:mb-8" />
          
          <p className="text-charcoal/70 leading-relaxed mb-6 md:mb-8 font-light text-[11px] md:text-base whitespace-pre-wrap">
            {product.description}
          </p>

          {/* Bangle Size Selector */}
          {product.sizes && product.sizes.length > 0 && (
            <div className="mb-6 md:mb-8 p-3.5 md:p-4 bg-cream/60 border border-charcoal/10 rounded-xl animate-fade-in">
              <div className="flex justify-between items-center mb-2.5">
                <span className="text-[11px] md:text-xs uppercase tracking-widest text-charcoal/80 font-medium">
                  Bangle Size
                </span>
                <span className="text-[11px] md:text-xs text-[#C4A47C] font-semibold">
                  Selected: {selectedSize}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {product.sizes.map((size: string) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setSelectedSize(size)}
                    className={`px-3.5 py-1.5 md:px-5 md:py-2 rounded-lg text-xs md:text-sm font-medium transition-all border ${
                      selectedSize === size
                        ? 'bg-[#C4A47C] text-white border-[#C4A47C] shadow-sm scale-105'
                        : 'bg-white text-charcoal/70 border-charcoal/20 hover:border-[#C4A47C] hover:text-charcoal'
                    }`}
                  >
                    Size {size}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2 md:gap-4 mb-4 md:mb-8">
            <button 
              disabled={!hasStock}
              onClick={() => {
                if (!hasStock) return;
                const itemData: any = {
                  id: selectedSize ? `${product.id}-${selectedSize}` : product.id,
                  productId: product.id,
                  name: product.name,
                  price: `₹ ${product.finalPrice}`,
                  image: product.images[0]
                };
                if (product.stock != null) {
                  itemData.stock = product.stock;
                }
                if (selectedSize) {
                  itemData.size = selectedSize;
                }
                addToCart(itemData);
              }} 
              className={`flex-1 btn-luxury btn-luxury-solid py-2.5 md:py-4 flex items-center justify-center gap-2 md:gap-3 text-[11px] md:text-sm min-w-0 ${!hasStock ? 'opacity-50 cursor-not-allowed bg-charcoal/50 border-none hover:bg-charcoal/50 hover:text-white' : ''}`}
            >
              {hasStock ? (
                <><ShoppingBag size={14} className="md:w-[18px] md:h-[18px]" /> Add to Cart</>
              ) : (
                'OUT OF STOCK'
              )}
            </button>
            <button 
              onClick={(e) => {
                e.preventDefault();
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
              className="flex items-center justify-center text-charcoal/60 hover:text-red-500 transition-colors px-2 md:px-4"
              aria-label={isInWishlist(product.id) ? 'Remove from wishlist' : 'Add to wishlist'}
                  aria-pressed={isInWishlist(product.id)}
            >
              <Heart size={20} className={`md:w-[24px] md:h-[24px] transition-colors ${isInWishlist(product.id) ? "fill-red-500 text-red-500" : ""}`} />
            </button>
          </div>
          
          {hasStock && product.stock < 5 && (
            <p className="text-orange-600/80 text-[11px] md:text-sm font-medium mb-4 md:mb-8 flex items-center gap-1.5 md:gap-2">
              <span className="w-1.5 h-1.5 md:w-2 md:h-2 rounded-full bg-orange-500 animate-pulse"></span>
              Only {product.stock} {product.stock === 1 ? 'item' : 'items'} left in stock. Hurry!
            </p>
          )}

          {/* Collapsible Details */}
          <div className="border-t border-charcoal/10">
            <details className="group [&_summary::-webkit-details-marker]:hidden" open>
              <summary className="flex items-center justify-between py-3 md:py-5 cursor-pointer text-charcoal">
                <span className="font-medium uppercase tracking-widest text-[11px] md:text-sm">Product Details</span>
                <span className="transition duration-300 group-open:-rotate-180">
                  <svg fill="none" height="20" shapeRendering="geometricPrecision" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 24 24" className="w-[14px] md:w-[24px]"><path d="M6 9l6 6 6-6"></path></svg>
                </span>
              </summary>
              <div className="text-charcoal/60 text-[11px] md:text-sm font-light leading-relaxed pb-3 md:pb-6 animate-fade-in">
                <ul className="list-disc pl-4 space-y-1.5 md:space-y-2">
                  <li>Premium quality plating ensuring long-lasting shine.</li>
                  <li>Hypoallergenic materials suitable for sensitive skin.</li>
                  <li>Handcrafted finish mimicking pure gold aesthetics.</li>
                  <li>Secure and comfortable fastening mechanism.</li>
                </ul>
              </div>
            </details>
            
            <details className="group [&_summary::-webkit-details-marker]:hidden border-t border-charcoal/10" open>
              <summary className="flex items-center justify-between py-3 md:py-5 cursor-pointer text-charcoal">
                <span className="font-medium uppercase tracking-widest text-[11px] md:text-sm">Care Instructions</span>
                <span className="transition duration-300 group-open:-rotate-180">
                  <svg fill="none" height="20" shapeRendering="geometricPrecision" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 24 24" className="w-[14px] md:w-[24px]"><path d="M6 9l6 6 6-6"></path></svg>
                </span>
              </summary>
              <div className="text-charcoal/60 text-[11px] md:text-sm font-light leading-relaxed pb-3 md:pb-6">
                Avoid direct contact with perfume, deodorant, and water. Store in a cool, dry place inside a ziplock bag or airtight container when not in use.
              </div>
            </details>
          </div>
        </div>
      </div>

      <ReviewSection productId={id!} reviews={reviews} onReviewAdded={refreshReviews} />

      {/* RELATED PIECES */}
      {relatedProducts.length > 0 && (
        <div className="mt-16 md:mt-24 border-t border-charcoal/10 pt-10 md:pt-16">
          <h2 className="text-xl md:text-2xl font-serif text-charcoal mb-6 md:mb-10 text-center">You May Also Like</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-8">
            {relatedProducts.map(relProduct => {
              const relHasStock = relProduct.stock > 0;
              return (
              <Link to={`/product/${relProduct.id}`} key={relProduct.id} className="group cursor-pointer">
                <div className="relative aspect-[3/4] overflow-hidden bg-[#FAF8F5] mb-3 md:mb-4 rounded-lg shadow-sm group-hover:shadow-md transition-shadow">
                  {/* Main Image */}
                  <img 
                    src={relProduct.images[0]} 
                    alt={relProduct.name} 
                    className={`absolute inset-0 w-full h-full object-cover mix-blend-multiply transition-all duration-700 ${relProduct.images.length > 1 ? 'group-hover:opacity-0' : 'group-hover:scale-105'}`}
                    loading="lazy"
                  />
                  {/* Model Image */}
                  {relProduct.images.length > 1 && (
                    <img 
                      src={relProduct.images[1]} 
                      alt={`${relProduct.name} worn`} 
                      className="absolute inset-0 w-full h-full object-cover mix-blend-multiply opacity-0 transition-all duration-700 group-hover:opacity-100 group-hover:scale-105"
                      loading="lazy"
                    />
                  )}
                  <div className="absolute inset-0 bg-black/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                  
                  {/* Tags */}
                  <div className="absolute top-2 right-2 flex flex-col gap-1 items-end pointer-events-none z-10">
                    {!relHasStock && (
                      <div className="bg-red-900/90 text-white text-[11px] md:text-[8px] font-bold tracking-[0.2em] px-2 py-1 uppercase rounded-sm shadow-sm">
                        OUT OF STOCK
                      </div>
                    )}
                    {relHasStock && relProduct.hasOffer && (
                      <div className="bg-[#C4A47C] text-white text-[11px] md:text-[8px] font-bold tracking-[0.2em] px-2 py-1 uppercase rounded-sm shadow-sm">
                        {relProduct.offerPercentage}% OFF
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex flex-col text-center px-1">
                  <h3 className="font-serif text-[13px] md:text-base text-charcoal mb-1 truncate">{relProduct.name}</h3>
                  <div className="flex items-center justify-center gap-2">
                    {relProduct.hasOffer && (
                      <span className="text-charcoal/40 text-[11px] line-through">₹ {relProduct.basePrice}</span>
                    )}
                    <p className="text-[#C4A47C] text-[13px] md:text-[15px] font-medium">₹ {relProduct.finalPrice}</p>
                  </div>
                </div>
              </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductDetail;
