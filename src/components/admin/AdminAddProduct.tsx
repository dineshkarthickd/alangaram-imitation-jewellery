import React, { useState, useEffect, useRef } from 'react';
import { collection, addDoc, doc, updateDoc, query, where, getDocs, increment } from 'firebase/firestore';
import { db } from '../../config/firebase';
import { useAuth } from '../../context/AuthContext';
import { Upload, Plus, Loader2, CheckCircle2, AlertCircle, ChevronDown } from 'lucide-react';

interface AdminAddProductProps {
  editingProduct: any | null;
  setEditingProduct: (product: any | null) => void;
  onCancelEdit?: () => void;
}

const validateImageFile = (file: File): string => {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return 'Only JPG, PNG or WEBP images are allowed';
  if (file.size > 5 * 1024 * 1024) return 'Image must be 5 MB or smaller';
  return '';
};

const AdminAddProduct: React.FC<AdminAddProductProps> = ({ editingProduct, setEditingProduct, onCancelEdit }) => {
  const { currentUser } = useAuth();
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [mainImage, setMainImage] = useState<File | null>(null);
  const [modelImage, setModelImage] = useState<File | null>(null);
  const [mainPreview, setMainPreview] = useState<string | null>(null);
  const [modelPreview, setModelPreview] = useState<string | null>(null);
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  
  const [formData, setFormData] = useState({
    productId: '',
    name: '',
    price: '',
    hasOffer: false,
    offerPercentage: '',
    category: '',
    subcategories: [] as string[],
    sizes: [] as string[],
    stock: '',
    description: ''
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const loadedStockRef = useRef<number | null>(null);
  const modelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingProduct) {
      const initStock = Number(editingProduct.stock);
      loadedStockRef.current = Number.isFinite(initStock) ? initStock : 0;
      setFormData({
        productId: String(editingProduct.productId ?? '').replace('#', ''),
        name: editingProduct.name,
        price: String(editingProduct.basePrice),
        hasOffer: editingProduct.hasOffer,
        offerPercentage: String(editingProduct.offerPercentage),
        category: editingProduct.category,
        subcategories: editingProduct.subcategories || [],
        sizes: editingProduct.sizes || [],
        stock: String(Number(editingProduct.stock) || 0),
        description: editingProduct.description ?? ''
      });
      const imgs = Array.isArray(editingProduct.images) ? editingProduct.images : [];
      setMainPreview(imgs[0] || null);
      if (imgs.length > 1) {
        setModelPreview(imgs[1]);
      } else {
        setModelPreview(null);
      }
      setMainImage(null);
      setModelImage(null);
      setSuccessMessage(null);
    } else {
      loadedStockRef.current = null;
      setFormData({ productId: '', name: '', price: '', hasOffer: false, offerPercentage: '', category: '', subcategories: [], sizes: [], stock: '', description: '' });
      setMainPreview(null);
      setModelPreview(null);
      setMainImage(null);
      setModelImage(null);
    }
    setGlobalError(null);
    setFormErrors({});
  }, [editingProduct]);

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const uploadToCloudinary = async (file: File) => {
    const token = currentUser ? await currentUser.getIdToken() : '';
    const signRes = await fetch('/api/cloudinary-sign', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!signRes.ok) {
      const errData = await signRes.json().catch(() => ({}));
      throw new Error(errData.error || "Failed to obtain Cloudinary upload signature");
    }

    const { timestamp, signature, apiKey, cloudName, folder } = await signRes.json();

    const imageFormData = new FormData();
    imageFormData.append('file', file);
    imageFormData.append('api_key', apiKey);
    imageFormData.append('timestamp', String(timestamp));
    imageFormData.append('signature', signature);
    if (folder) {
      imageFormData.append('folder', folder);
    }

    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: 'POST',
      body: imageFormData
    });

    if (!res.ok) {
      const uploadErr = await res.json().catch(() => ({}));
      throw new Error(uploadErr.error?.message || "Cloudinary upload failed");
    }

    const data = await res.json();
    return data.secure_url.replace('/upload/', '/upload/f_auto,q_auto,w_1000/');
  };

  const handleProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGlobalError(null);
    setSuccessMessage(null);

    const cleanSku = formData.productId.trim();
    const cleanName = formData.name.trim();
    const cleanDesc = formData.description.trim();

    const initialSku = editingProduct?.productId?.replace('#', '').trim();
    const isUnchangedEditSku = Boolean(editingProduct && cleanSku === initialSku);
    const errors: Record<string, string> = {};
    if (!editingProduct && !mainImage) errors.mainImage = "Product Image is required";
    if (!cleanSku) {
      errors.productId = "Product ID is required";
    } else if (!isUnchangedEditSku && !/^\d+$/.test(cleanSku)) {
      errors.productId = "Product ID (SKU) must contain only digits";
    } else if (!isUnchangedEditSku && /^0\d/.test(cleanSku)) {
      errors.productId = "Product ID must not start with 0";
    }
    if (!cleanName) errors.name = "Product Name is required";
    
    const numPrice = Number(formData.price);
    if (!formData.price || isNaN(numPrice) || numPrice <= 0) {
      errors.price = "Base Price must be greater than 0";
    }

    if (formData.hasOffer) {
      const numOffer = Number(formData.offerPercentage);
      if (!formData.offerPercentage || isNaN(numOffer) || numOffer < 1 || numOffer > 90) {
        errors.offerPercentage = "Discount percentage must be between 1 and 90";
      }
    }

    if (!formData.stock) errors.stock = "Initial Stock is required";
    if (!formData.category) errors.category = "Category is required";
    if (formData.subcategories.includes('Bangle') && formData.sizes.length === 0) {
      errors.sizes = "Please select at least one bangle size";
    }
    if (!cleanDesc) errors.description = "Description is required";

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }
    
    setFormErrors({});
    
    setLoading(true);

    try {
      const wasEditing = Boolean(editingProduct);
      const fullProductId = `#${cleanSku}`;

      // 1. Validate Duplicate Product ID (Ignore current product if editing)
      const q = query(collection(db, "products"), where("productId", "==", fullProductId));
      const querySnapshot = await getDocs(q);
      const isDuplicate = querySnapshot.docs.some(d => d.id !== editingProduct?.id);
      if (isDuplicate) {
        setLoading(false);
        setGlobalError(`Product ID ${fullProductId} is already in use! Please choose a unique serial number.`);
        scrollToTop();
        return;
      }

      // 2. Upload Images (If new files are selected, upload them. Otherwise keep existing URLs from preview state)
      const mainUrl = mainImage ? await uploadToCloudinary(mainImage) : mainPreview;
      const modelUrl = modelImage ? await uploadToCloudinary(modelImage) : modelPreview;

      // 3. Calculate Final Price
      const basePrice = Number(formData.price);
      let finalPrice = basePrice;
      if (formData.hasOffer && formData.offerPercentage) {
        const discount = basePrice * (Number(formData.offerPercentage) / 100);
        finalPrice = Math.round(basePrice - discount);
      }
      if (finalPrice < 1) {
        setFormErrors({ offerPercentage: 'Final price after offer must be at least ₹1' });
        setLoading(false);
        return;
      }

      // 4. Save or Update in Firestore
      if (editingProduct) {
        const updatePayload: Record<string, any> = {
          productId: fullProductId,
          name: cleanName,
          basePrice: basePrice,
          finalPrice: finalPrice,
          hasOffer: formData.hasOffer,
          offerPercentage: formData.hasOffer ? Number(formData.offerPercentage) : 0,
          category: formData.category,
          subcategories: formData.subcategories,
          sizes: formData.subcategories.includes('Bangle') ? formData.sizes : [],
          description: cleanDesc,
          images: [mainUrl, modelUrl].filter(Boolean)
        };

        const newStock = Number(formData.stock);
        const loadedStock = loadedStockRef.current;
        if (loadedStock !== null && newStock !== loadedStock) {
          updatePayload.stock = increment(newStock - loadedStock);
        }

        await updateDoc(doc(db, "products", editingProduct.id), updatePayload);
      } else {
        const productData = {
          productId: fullProductId,
          name: cleanName,
          basePrice: basePrice,
          finalPrice: finalPrice,
          hasOffer: formData.hasOffer,
          offerPercentage: formData.hasOffer ? Number(formData.offerPercentage) : 0,
          category: formData.category,
          subcategories: formData.subcategories,
          sizes: formData.subcategories.includes('Bangle') ? formData.sizes : [],
          description: cleanDesc,
          stock: Number(formData.stock),
          images: [mainUrl, modelUrl].filter(Boolean),
          createdAt: new Date()
        };
        await addDoc(collection(db, "products"), productData);
      }

      setSuccessMessage(
        wasEditing
          ? 'Product updated'
          : 'Product successfully added to inventory and Cloudinary!'
      );
      scrollToTop();
      
      // Reset form
      setEditingProduct(null);
      setFormData({ productId: '', name: '', price: '', hasOffer: false, offerPercentage: '', category: '', subcategories: [], sizes: [], stock: '', description: '' });
      setMainImage(null);
      setModelImage(null);
      setMainPreview(null);
      setModelPreview(null);
      
    } catch (error) {
      console.error("Error saving product:", error);
      setGlobalError("Failed to save product. Check your network and Cloudinary preset.");
      scrollToTop();
    } finally {
      setLoading(false);
    }
  };

  const calculatedOfferPrice = formData.hasOffer && formData.price && formData.offerPercentage 
    ? Math.round(Number(formData.price) - (Number(formData.price) * (Number(formData.offerPercentage) / 100))) 
    : formData.price;

  return (
    <div className="animate-fade-in min-w-0">
      {globalError && (
        <div className="mb-8 p-4 bg-red-50 border border-red-200 rounded-lg flex items-center gap-3 text-red-700 shadow-sm min-w-0">
          <AlertCircle size={20} className="flex-shrink-0" />
          <p className="font-medium text-[10px] md:text-sm">{globalError}</p>
        </div>
      )}
      {successMessage && !globalError && (
        <div className="mb-8 p-4 bg-green-50 border border-green-200 rounded-lg flex items-center gap-3 text-green-700 shadow-sm min-w-0">
          <CheckCircle2 size={20} className="flex-shrink-0" />
          <p className="text-[10px] md:text-sm">{successMessage}</p>
        </div>
      )}

      <form onSubmit={handleProductSubmit} className="space-y-6 md:space-y-10 bg-white/50 p-4 md:p-8 rounded-2xl border border-charcoal/5 shadow-sm min-w-0">
        
        <h2 className="text-xl md:text-2xl font-serif text-charcoal mb-4 md:mb-6 border-b border-charcoal/10 pb-4">
          {editingProduct ? 'Update Existing Product' : 'Create New Product'}
        </h2>
        
        {/* ID & Basic Info */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 min-w-0">
          <div className="min-w-0">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Product ID (SKU)</label>
            <div className={`flex items-center border-b transition-colors min-w-0 ${formErrors.productId ? 'border-red-500' : 'border-charcoal/20 focus-within:border-[#C4A47C]'}`}>
              <span className="text-charcoal/50 font-serif text-lg md:text-xl pl-2 pr-1 pb-2">#</span>
              <input 
                type="number" placeholder="101" disabled={!!editingProduct}
                className="w-full bg-transparent py-2 md:py-3 outline-none disabled:opacity-50 text-[10px] md:text-sm"
                value={formData.productId} onChange={(e) => { setFormData({...formData, productId: e.target.value}); setFormErrors({...formErrors, productId: ''}); }}
              />
            </div>
            {formErrors.productId && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.productId}</p>}
          </div>
          <div className="min-w-0">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Product Name</label>
            <input 
              type="text" placeholder="e.g. Classic Gold Choker"
              className={`w-full bg-transparent border-b py-2 md:py-3 outline-none transition-colors text-[10px] md:text-sm ${formErrors.name ? 'border-red-500' : 'border-charcoal/20 focus:border-[#C4A47C]'}`}
              value={formData.name} onChange={(e) => { setFormData({...formData, name: e.target.value}); setFormErrors({...formErrors, name: ''}); }}
            />
            {formErrors.name && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.name}</p>}
          </div>
        </div>

        {/* Dual Image Upload */}
        <div className="min-w-0">
          <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2 md:mb-4">Product Imagery (Cloudinary)</label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 min-w-0">
            {/* Main Image */}
            <div className="min-w-0">
              <label className={`flex flex-col items-center justify-center w-full h-40 md:h-56 border-2 border-dashed rounded-xl cursor-pointer bg-cream/30 hover:bg-cream/70 transition-colors overflow-hidden relative min-w-0 ${formErrors.mainImage ? 'border-red-500' : 'border-charcoal/20'}`}>
                {mainPreview ? <img src={mainPreview} className="w-full h-full object-contain" /> : (
                  <div className="flex flex-col items-center text-center p-4 min-w-0">
                    <Upload className="w-6 h-6 md:w-8 md:h-8 mb-2 text-charcoal/40" />
                    <p className="text-[10px] md:text-sm font-semibold text-[#C4A47C]">Product Image</p>
                    <p className="text-[10px] md:text-xs text-charcoal/50 mt-1">(Standalone item)</p>
                  </div>
                )}
                <input type="file" className="hidden" accept="image/*" onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    const err = validateImageFile(e.target.files[0]);
                    if (err) { setFormErrors({...formErrors, mainImage: err}); e.target.value = ''; return; }
                    setMainImage(e.target.files[0]); setMainPreview(URL.createObjectURL(e.target.files[0])); setFormErrors({...formErrors, mainImage: ''});
                  }
                }} />
              </label>
              {formErrors.mainImage && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.mainImage}</p>}
            </div>

            {/* Model Image */}
            <div className="min-w-0">
              <label className="flex flex-col items-center justify-center w-full h-40 md:h-56 border-2 border-charcoal/20 border-dashed rounded-xl cursor-pointer bg-cream/30 hover:bg-cream/70 transition-colors overflow-hidden relative min-w-0">
                {modelPreview ? <img src={modelPreview} className="w-full h-full object-contain" /> : (
                  <div className="flex flex-col items-center text-center p-4 min-w-0">
                    <Upload className="w-6 h-6 md:w-8 md:h-8 mb-2 text-charcoal/40" />
                    <p className="text-[10px] md:text-sm font-semibold text-charcoal/70">Model Image <span className="font-normal text-[10px] md:text-xs opacity-70">(Optional)</span></p>
                    <p className="text-[10px] md:text-xs text-charcoal/50 mt-1">Model wearing the item</p>
                  </div>
                )}
                <input ref={modelInputRef} type="file" className="hidden" accept="image/*" onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    const err = validateImageFile(e.target.files[0]);
                    if (err) { setFormErrors({...formErrors, modelImage: err}); e.target.value = ''; return; }
                    setModelImage(e.target.files[0]); setModelPreview(URL.createObjectURL(e.target.files[0]));
                  }
                }} />
              </label>
              {formErrors.modelImage && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 font-medium">{formErrors.modelImage}</p>}
              {editingProduct && modelPreview && (
                <button
                  type="button"
                  onClick={() => {
                    setModelImage(null);
                    setModelPreview(null);
                    if (modelInputRef.current) {
                      modelInputRef.current.value = '';
                    }
                  }}
                  className="mt-2 text-[11px] md:text-xs text-red-600 hover:text-red-700 font-medium underline"
                >
                  Remove model image
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Pricing & Offers */}
        <div className="p-4 md:p-6 border border-[#C4A47C]/20 rounded-xl bg-[#C4A47C]/5 space-y-4 md:space-y-6 min-w-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 min-w-0">
            <div className="min-w-0">
              <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Base Price (₹)</label>
              <input 
                type="number" placeholder="e.g. 2499"
                className={`w-full bg-transparent border-b py-2 md:py-3 outline-none transition-colors text-[10px] md:text-sm ${formErrors.price ? 'border-red-500' : 'border-charcoal/20 focus:border-[#C4A47C]'}`}
                value={formData.price} onChange={(e) => { setFormData({...formData, price: e.target.value}); setFormErrors({...formErrors, price: ''}); }}
              />
              {formErrors.price && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.price}</p>}
            </div>
            <div className="flex flex-col justify-center md:pt-6 min-w-0">
              <label className="flex items-center gap-3 cursor-pointer min-w-0">
                <input 
                  type="checkbox" 
                  className="w-4 h-4 md:w-5 md:h-5 accent-[#C4A47C] flex-shrink-0"
                  checked={formData.hasOffer} 
                  onChange={(e) => setFormData({...formData, hasOffer: e.target.checked})}
                />
                <span className="text-charcoal font-medium text-[10px] md:text-base">Apply Special Offer to this product</span>
              </label>
            </div>
          </div>

          {formData.hasOffer && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 animate-fade-in min-w-0">
              <div className="min-w-0">
                <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Discount Percentage (%)</label>
                <input 
                  type="number" placeholder="e.g. 20" min="1" max="90"
                  className={`w-full bg-transparent border-b py-2 md:py-3 outline-none font-bold transition-colors text-[10px] md:text-sm ${formErrors.offerPercentage ? 'border-red-500 text-red-500' : 'border-[#C4A47C] focus:border-[#C4A47C] text-[#C4A47C]'}`}
                  value={formData.offerPercentage} onChange={(e) => { setFormData({...formData, offerPercentage: e.target.value}); setFormErrors({...formErrors, offerPercentage: ''}); }}
                />
                {formErrors.offerPercentage && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.offerPercentage}</p>}
              </div>
              <div className="flex flex-col justify-end md:pb-2 min-w-0">
                <p className="text-[10px] md:text-sm text-charcoal/60">Final Selling Price: <strong className="text-lg md:text-xl text-[#C4A47C]">₹ {calculatedOfferPrice || '0'}</strong></p>
              </div>
            </div>
          )}
        </div>

        {/* Stock & Category */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 min-w-0">
          <div className="min-w-0">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">{editingProduct ? 'Stock Quantity' : 'Initial Stock Quantity'}</label>
            <input 
              type="number" placeholder="e.g. 10" min="0"
              className={`w-full bg-transparent border-b py-2 md:py-3 outline-none transition-colors text-[10px] md:text-sm ${formErrors.stock ? 'border-red-500' : 'border-charcoal/20 focus:border-[#C4A47C]'}`}
              value={formData.stock} onChange={(e) => { setFormData({...formData, stock: e.target.value}); setFormErrors({...formErrors, stock: ''}); }}
            />
            {formErrors.stock && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.stock}</p>}
          </div>
          <div className="relative min-w-0">
            <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Category</label>
            <button
              type="button"
              aria-expanded={isCategoryDropdownOpen}
              className={`w-full text-left bg-transparent border-b py-2 md:py-3 flex justify-between items-center cursor-pointer transition-colors text-[10px] md:text-sm min-w-0 ${formErrors.category ? 'border-red-500' : 'border-charcoal/20 hover:border-[#C4A47C]'}`}
              onClick={() => setIsCategoryDropdownOpen(!isCategoryDropdownOpen)}
            >
              <span className={`truncate pr-2 ${formData.category ? 'text-charcoal' : 'text-charcoal/50'}`}>
                {formData.category ? `${formData.category} Jewellery` : 'Select Category'}
              </span>
              <ChevronDown size={18} className={`text-charcoal/50 transition-transform duration-300 flex-shrink-0 ${isCategoryDropdownOpen ? 'rotate-180' : ''}`} />
            </button>
            {formErrors.category && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.category}</p>}
            
            {/* Custom Dropdown Menu */}
            {isCategoryDropdownOpen && (
              <div className="absolute top-full left-0 w-full mt-1 bg-white border border-charcoal/10 rounded-xl shadow-xl z-50 overflow-hidden animate-fade-in">
                {['Forming', 'Imitation', 'Gold Plating', 'Combo'].map((cat) => (
                  <button
                    type="button"
                    key={cat}
                    className={`block w-full text-left px-4 py-2 md:py-3 cursor-pointer transition-colors text-[10px] md:text-sm ${formData.category === cat ? 'bg-[#C4A47C]/10 text-[#C4A47C] font-medium' : 'text-charcoal hover:bg-charcoal/5'}`}
                    onClick={() => {
                      setFormData({...formData, category: cat});
                      setFormErrors({...formErrors, category: ''});
                      setIsCategoryDropdownOpen(false);
                    }}
                  >
                    {cat} Jewellery
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Subcategories (Product Types) */}
        <div className="min-w-0">
          <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-3">Product Type (Select one or more)</label>
          <div className="flex flex-wrap gap-3">
            {['Chain', 'Necklace', 'Earrings', 'Bangle', 'Kolusu (payal)'].map((type) => {
              const isSelected = formData.subcategories.includes(type);
              return (
                <label 
                  key={type} 
                  className={`flex items-center gap-2 px-4 py-2 rounded-full cursor-pointer transition-colors border text-[10px] md:text-sm ${isSelected ? 'bg-[#C4A47C] border-[#C4A47C] text-white' : 'bg-white border-charcoal/20 text-charcoal/70 hover:border-[#C4A47C]'}`}
                >
                  <input 
                    type="checkbox"
                    className="hidden"
                    checked={isSelected}
                    onChange={(e) => {
                      let newSub = [...formData.subcategories];
                      if (e.target.checked) {
                        newSub.push(type);
                      } else {
                        newSub = newSub.filter(t => t !== type);
                      }
                      setFormData({...formData, subcategories: newSub});
                    }}
                  />
                  {type}
                </label>
              );
            })}
          </div>
        </div>

        {/* Bangle Size Selector (Shown only when Bangle is selected) */}
        {formData.subcategories.includes('Bangle') && (
          <div className="min-w-0 animate-fade-in p-4 md:p-5 bg-[#C4A47C]/5 border border-[#C4A47C]/20 rounded-xl space-y-3">
            <div className="flex justify-between items-center">
              <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/80 font-medium">
                Bangle Size (Select available sizes)
              </label>
              <button
                type="button"
                onClick={() => {
                  const allSizes = ['2/4', '2/6', '2/8', '2/10'];
                  const allSelected = allSizes.every(s => formData.sizes.includes(s));
                  setFormData({ ...formData, sizes: allSelected ? [] : allSizes });
                  setFormErrors({ ...formErrors, sizes: '' });
                }}
                className="text-[10px] md:text-xs text-[#C4A47C] hover:underline font-medium"
              >
                {['2/4', '2/6', '2/8', '2/10'].every(s => formData.sizes.includes(s)) ? 'Deselect All' : 'Select All'}
              </button>
            </div>
            <div className="flex flex-wrap gap-2.5 md:gap-3">
              {['2/4', '2/6', '2/8', '2/10'].map((size) => {
                const isSelected = formData.sizes.includes(size);
                return (
                  <label 
                    key={size} 
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg cursor-pointer transition-all border text-[11px] md:text-sm font-medium ${
                      isSelected 
                        ? 'bg-[#C4A47C] border-[#C4A47C] text-white shadow-sm' 
                        : 'bg-white border-charcoal/20 text-charcoal/70 hover:border-[#C4A47C]'
                    }`}
                  >
                    <input 
                      type="checkbox"
                      className="hidden"
                      checked={isSelected}
                      onChange={(e) => {
                        let newSizes = [...formData.sizes];
                        if (e.target.checked) {
                          newSizes.push(size);
                        } else {
                          newSizes = newSizes.filter(s => s !== size);
                        }
                        setFormData({ ...formData, sizes: newSizes });
                        setFormErrors({ ...formErrors, sizes: '' });
                      }}
                    />
                    <span>Size {size}</span>
                  </label>
                );
              })}
            </div>
            {formErrors.sizes && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.sizes}</p>}
          </div>
        )}

        <div className="min-w-0">
          <label className="block text-[10px] md:text-sm uppercase tracking-wider text-charcoal/70 mb-2">Description</label>
          <textarea 
            rows={3} placeholder="Detailed description of the piece..."
            className={`w-full bg-transparent border-b py-2 md:py-3 outline-none transition-colors resize-none text-[10px] md:text-sm ${formErrors.description ? 'border-red-500' : 'border-charcoal/20 focus:border-[#C4A47C]'}`}
            value={formData.description} onChange={(e) => { setFormData({...formData, description: e.target.value}); setFormErrors({...formErrors, description: ''}); }}
          ></textarea>
          {formErrors.description && <p className="text-red-500 text-[10px] md:text-xs mt-1.5 animate-fade-in font-medium">{formErrors.description}</p>}
        </div>

        <div className="w-full flex flex-col md:flex-row justify-center gap-3 md:gap-4 mt-3 md:mt-4">
          {editingProduct && (
            <button 
              type="button" 
              onClick={() => {
                // Reset form
                setEditingProduct(null);
                setFormData({ productId: '', name: '', price: '', hasOffer: false, offerPercentage: '', category: '', subcategories: [], sizes: [], stock: '', description: '' });
                setMainImage(null);
                setModelImage(null);
                setMainPreview(null);
                setModelPreview(null);
                if (onCancelEdit) onCancelEdit();
              }}
              disabled={loading} 
              className="flex-1 py-2.5 md:py-4 flex items-center justify-center text-[9px] md:text-sm text-charcoal/60 hover:text-charcoal bg-white/50 border border-charcoal/20 hover:border-charcoal hover:bg-cream transition-colors rounded-sm tracking-widest uppercase font-medium min-w-0"
            >
              Cancel
            </button>
          )}
          <button type="submit" disabled={loading} className={`btn-luxury btn-luxury-solid ${editingProduct ? 'flex-[2]' : 'w-[85%] md:w-full'} py-2.5 md:py-4 flex items-center justify-center gap-1.5 md:gap-2 text-[9px] md:text-sm min-w-0`}>
            {loading ? (
              <><Loader2 className="animate-spin md:w-[20px] md:h-[20px] w-3 h-3" /> <span className="inline">Processing & Uploading...</span></>
            ) : (
              <>
                <Plus size={20} className="hidden md:block" /> 
                <span className="inline">{editingProduct ? 'Update Product' : 'Create Product & Add to Store'}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};

export default AdminAddProduct;
