import { Link } from 'react-router-dom';
import { Compass, ArrowRight } from 'lucide-react';

const NotFound = () => {
  return (
    <div className="pt-28 md:pt-36 pb-20 md:pb-28 px-4 md:px-12 min-h-[75vh] flex flex-col items-center justify-center text-center animate-fade-in w-full max-w-xl mx-auto">
      <div className="w-16 h-16 md:w-20 md:h-20 bg-cream/70 rounded-full flex items-center justify-center mb-6 text-[#C4A47C] border border-[#C4A47C]/30 shadow-sm">
        <Compass size={36} strokeWidth={1.5} className="animate-spin-slow" />
      </div>
      <p className="text-[10px] md:text-xs uppercase tracking-[0.25em] text-[#C4A47C] font-semibold mb-2">Page Not Found</p>
      <h1 className="font-serif text-3xl md:text-5xl text-charcoal mb-4 leading-tight">Lost in the Collection</h1>
      <p className="text-charcoal/70 text-xs md:text-base leading-relaxed mb-8 max-w-md">
        The jewellery piece or destination you are seeking cannot be found. Allow us to guide you back to our curated treasures.
      </p>
      <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
        <Link 
          to="/" 
          className="btn-luxury btn-luxury-solid px-8 py-3 text-xs md:text-sm tracking-widest flex items-center justify-center gap-2"
        >
          Return Home <ArrowRight size={14} />
        </Link>
        <Link 
          to="/products" 
          className="btn-luxury px-8 py-3 text-xs md:text-sm tracking-widest flex items-center justify-center"
        >
          Explore Jewellery
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
