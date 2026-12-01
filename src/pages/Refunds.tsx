
const Refunds = () => {
  return (
    <div className="pt-24 md:pt-32 pb-16 px-4 md:px-6 max-w-4xl mx-auto min-h-[70vh]">
      <div className="text-center mb-10 md:mb-16">
        <h1 className="text-3xl md:text-5xl font-serif text-charcoal mb-4">Cancellation & Refund Policy</h1>
        <p className="text-[10px] md:text-xs text-charcoal/50 uppercase tracking-[0.2em]">Last updated: October 1, 2026</p>
      </div>
      
      <div className="flex flex-col gap-8 md:gap-12">
        <div className="flex flex-col gap-3">
          <div className="text-lg md:text-xl font-serif text-charcoal">1. No Returns or Refunds</div>
          <div className="text-[13px] md:text-base text-charcoal/70 leading-relaxed font-light">
            We maintain a strict "No Returns and No Refunds" policy. Once an order is placed and delivered, we do not accept returns or offer refunds for any products.
          </div>
        </div>
        
        <div className="flex flex-col gap-3">
          <div className="text-lg md:text-xl font-serif text-charcoal">2. Damaged Products Exception</div>
          <div className="text-[13px] md:text-base text-charcoal/70 leading-relaxed font-light">
            The only exception to our policy is if you receive an item that is severely damaged during transit. If this happens, you must take a clear photograph or unboxing video of the damaged item immediately upon receiving the package.
          </div>
        </div>
        
        <div className="flex flex-col gap-3">
          <div className="text-lg md:text-xl font-serif text-charcoal">3. How to Report Damage</div>
          <div className="text-[13px] md:text-base text-charcoal/70 leading-relaxed font-light">
            Please connect with us directly through <a href="https://wa.me/916374292001" target="_blank" rel="noopener noreferrer" className="font-semibold text-charcoal underline underline-offset-2 hover:text-[#C4A47C]">WhatsApp</a> at <a href="tel:+916374292001" className="font-semibold text-charcoal hover:underline">+91 63742 92001</a> with your order details and the proof of damage. Our team will review your case directly on WhatsApp and assist you with a resolution.
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className="text-lg md:text-xl font-serif text-charcoal">4. Order Cancellation</div>
          <div className="text-[13px] md:text-base text-charcoal/70 leading-relaxed font-light">
            Orders can be cancelled before dispatch by contacting us directly on <a href="https://wa.me/916374292001" target="_blank" rel="noopener noreferrer" className="font-semibold text-charcoal underline underline-offset-2 hover:text-[#C4A47C]">WhatsApp</a> at <a href="tel:+916374292001" className="font-semibold text-charcoal hover:underline">+91 63742 92001</a> with your order details. Once dispatched, orders cannot be cancelled.
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className="text-lg md:text-xl font-serif text-charcoal">5. Failed Payments</div>
          <div className="text-[13px] md:text-base text-charcoal/70 leading-relaxed font-light">
            If money is debited from your account during checkout but your order is not confirmed, the amount is automatically refunded by your bank or Razorpay within 5–7 working days. If you need any help, please contact us on <a href="https://wa.me/916374292001" target="_blank" rel="noopener noreferrer" className="font-semibold text-charcoal underline underline-offset-2 hover:text-[#C4A47C]">WhatsApp</a> with your Razorpay Payment ID or email <a href="mailto:alangaramimitationjewellery@gmail.com" className="font-semibold text-charcoal underline underline-offset-2 hover:text-[#C4A47C]">alangaramimitationjewellery@gmail.com</a>.
          </div>
        </div>
      </div>
    </div>
  );
};

export default Refunds;
