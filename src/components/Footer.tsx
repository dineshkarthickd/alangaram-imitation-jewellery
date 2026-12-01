import { Link } from 'react-router-dom';

const Footer = () => {
  return (
    <footer className="bg-cream-dark pt-6 md:pt-14 pb-4 md:pb-8 px-4 md:px-8 border-t border-charcoal/5">
      <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-12 mb-6 md:mb-12">
        
        {/* LEFT: SOCIAL LINKS */}
        <div className="col-span-1 md:col-span-4 text-center md:text-left flex flex-col items-center md:items-start">
          <h4 className="font-serif text-lg md:text-[1.35rem] text-charcoal mb-3 md:mb-5">Connect With Us</h4>
          <div className="flex justify-center md:justify-start space-x-4 md:space-x-5 text-charcoal/70 items-center">
            <a href="https://www.instagram.com/alangaramimitationjewellery" target="_blank" rel="noopener noreferrer" className="hover:text-charcoal hover:-translate-y-1 transition-all duration-300" aria-label="Instagram">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" className="md:w-[22px] md:h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect width="20" height="20" x="2" y="2" rx="5" ry="5"/>
                <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/>
                <line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/>
              </svg>
            </a>
            <a href="https://www.youtube.com/@Alangaramimitationjewellery" target="_blank" rel="noopener noreferrer" className="hover:text-charcoal hover:-translate-y-1 transition-all duration-300" aria-label="YouTube">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" className="md:w-[24px] md:h-[24px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/>
                <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"/>
              </svg>
            </a>
            <a href="https://wa.me/916374292001" target="_blank" rel="noopener noreferrer" className="hover:text-charcoal hover:-translate-y-1 transition-all duration-300" aria-label="WhatsApp">
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-[18px] h-[18px] md:w-[24px] md:h-[24px]" xmlns="http://www.w3.org/2000/svg">
                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
              </svg>
            </a>
          </div>
          
          <div className="mt-4 md:mt-4 flex items-center justify-center md:justify-start gap-1.5 md:gap-2 text-charcoal/80">
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" className="md:w-[16px] md:h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect width="20" height="16" x="2" y="4" rx="2"/>
              <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>
            </svg>
            <a href="mailto:alangaramimitationjewellery@gmail.com" className="text-[11px] md:text-[14px] font-sans tracking-wide break-all text-center md:text-left hover:text-charcoal transition-colors">alangaramimitationjewellery@gmail.com</a>
          </div>

          <div className="mt-2 flex items-center justify-center md:justify-start gap-2 text-charcoal/80 text-[11px] md:text-[13px] font-sans">
            <a href="tel:+916374292001" className="hover:text-charcoal transition-colors">+91 63742 92001</a>
          </div>

          {/* MOBILE ONLY: LEGAL LINKS COMPACT ROW */}
          <div className="md:hidden flex flex-wrap justify-center items-center gap-x-3 gap-y-1 text-[11px] text-charcoal/70 mt-4 pt-3 border-t border-charcoal/5 w-full">
            <Link to="/contact" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors">Contact</Link>
            <span>•</span>
            <Link to="/terms" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors">Terms</Link>
            <span>•</span>
            <Link to="/privacy" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors">Privacy</Link>
            <span>•</span>
            <Link to="/refunds" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors">Refunds</Link>
            <span>•</span>
            <Link to="/shipping" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors">Shipping</Link>
          </div>
        </div>

        {/* CENTER: QUICK LINKS */}
        <div className="hidden md:block col-span-2">
          <h4 className="font-serif text-[1.35rem] text-charcoal mb-5">Quick Links</h4>
          <div className="flex flex-col space-y-3 text-charcoal/70">
            <Link to="/" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors text-[13px] font-medium tracking-wide w-fit">Home</Link>
            <Link to="/products" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors text-[13px] font-medium tracking-wide w-fit">Collections</Link>
            <Link to="/cart" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors text-[13px] font-medium tracking-wide w-fit">Shopping Cart</Link>
            <Link to="/contact" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors text-[13px] font-medium tracking-wide w-fit">Contact Us</Link>
          </div>
        </div>

        {/* CENTER: LEGAL */}
        <div className="hidden md:block col-span-3">
          <h4 className="font-serif text-[1.35rem] text-charcoal mb-5">Legal Policies</h4>
          <div className="flex flex-col space-y-3 text-charcoal/70">
            <Link to="/terms" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors text-[13px] font-medium tracking-wide w-fit">Terms & Conditions</Link>
            <Link to="/privacy" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors text-[13px] font-medium tracking-wide w-fit">Privacy Policy</Link>
            <Link to="/refunds" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors text-[13px] font-medium tracking-wide w-fit">Refund Policy</Link>
            <Link to="/shipping" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-charcoal transition-colors text-[13px] font-medium tracking-wide w-fit">Shipping Policy</Link>
          </div>
        </div>

        {/* RIGHT: BRAND STORY */}
        <div className="hidden md:block col-span-3 text-left">
          <h4 className="font-serif text-[1.35rem] text-charcoal mb-4">Our Story</h4>
          <p className="text-[14px] text-charcoal/80 leading-relaxed font-light">
            Crafting timeless imitation jewellery that blends deep-rooted tradition with modern elegance. Every piece is curated to add a touch of grace to your everyday moments. Made to be cherished.
          </p>
        </div>

      </div>
      
      {/* COPYRIGHT */}
      <div className="text-center text-[11px] md:text-[13px] tracking-wide text-charcoal/80 pt-4 md:pt-8 border-t border-charcoal/10 flex flex-col md:block gap-0.5 md:gap-1">
        <span>© {new Date().getFullYear()} Alangaram Imitation Jewellery. All rights reserved.</span>
        <span className="hidden md:inline"> | </span>
        <span>Developed by <a href="https://portfolio-dinesh-karthick.vercel.app/" target="_blank" rel="noopener noreferrer" className="text-charcoal hover:text-black transition-colors underline decoration-charcoal/40 underline-offset-2 font-medium">Dinesh Karthick Durgadas</a></span>
      </div>
    </footer>
  );
};

export default Footer;
