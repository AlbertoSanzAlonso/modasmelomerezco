import { useState, useRef, useEffect } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, ChevronLeft, Share2, Heart, ShoppingBag, X } from 'lucide-react';
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { useCartStore } from "@/store/useCartStore";
import { useAuthStore } from "@/store/useAuthStore";
import { motion, AnimatePresence } from 'framer-motion';
import { PRODUCT_PLACEHOLDER } from '@/lib/constants';
import type { ProductVariant, Color } from '@/types';
import {
  getUniqueSizes,
  hasStockForSize,
  hasStockForColor,
  findVariant,
  hasColorVariants,
  normalizeSize,
  isOneSizeOnlyProduct,
  getOneSizeForProduct,
  isProductSoldOut,
  getColorDisplayName,
  findImageIndexForColor,
  getCartItemKey,
} from '@/lib/productVariants';
import { getProductPath, isProductUuid } from '@/lib/productSlug';
import { formatEur, getProductCompareAtPrice, hasActiveOffer } from '@/lib/productOffer';
import { SeoHelmet } from '@/components/seo/SeoHelmet';
import { ColorSwatch } from '@/components/ui/ColorSwatch';
import {
  absoluteUrl,
  truncateDescription,
  OFFER_SHIPPING_DETAILS,
  MERCHANT_RETURN_POLICY,
} from '@/lib/seo/constants';

const ProductPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [selectedColorId, setSelectedColorId] = useState<number | null>(null);
  const [stockLimitNotice, setStockLimitNotice] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [activeMobileColorTooltip, setActiveMobileColorTooltip] = useState<string>('');
  const [activeImage, setActiveImage] = useState(0);
  const [galleryLayout, setGalleryLayout] = useState<{
    ready: boolean;
    isLandscape: boolean;
    aspect?: string;
  }>({ ready: false, isLandscape: false });
  const [showFullscreen, setShowFullscreen] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const tooltipTimeoutRef = useRef<any>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const galleryTouchStartX = useRef<number | null>(null);
  const galleryTouchStartY = useRef<number | null>(null);
  const galleryDidSwipe = useRef(false);
  const activeImageRef = useRef(0);
  activeImageRef.current = activeImage;

  const changeActiveImage = (next: number | ((prev: number) => number)) => {
    const resolved = typeof next === 'function' ? next(activeImageRef.current) : next;
    // Si el índice no cambia, no ocultar la foto: setActiveImage(mismo) no
    // re-dispara el efecto de carga y la galería se quedaría en ready:false.
    if (resolved === activeImageRef.current) return;
    // Mantener el aspect anterior mientras carga para no hacer flash de tamaño
    setGalleryLayout((prev) => ({ ...prev, ready: false }));
    setActiveImage(resolved);
  };

  useEffect(() => {
    setIsTouchDevice(window.matchMedia('(hover: none)').matches);
    return () => {
      if (tooltipTimeoutRef.current) {
        clearTimeout(tooltipTimeoutRef.current);
      }
    };
  }, []);

  const handleSizeSelect = (size: string, variants = product?.variants, colors: Color[] = product?.colors || []) => {
    setSelectedSize(size);
    setStockLimitNotice(false);
    if (!variants) return;

    const stillAvailable =
      selectedColorId != null && hasStockForColor(variants, size, selectedColorId);
    if (stillAvailable) return;

    const inStockColors = colors.filter((c) => hasStockForColor(variants, size, Number(c.id)));
    if (inStockColors.length === 1) {
      setSelectedColorId(Number(inStockColors[0].id));
    } else {
      // Sin color válido para esa talla → foto por defecto (primera)
      setSelectedColorId(null);
      changeActiveImage(0);
    }
  };

  const handleColorSelect = (colorId: number, colorName: string) => {
    setSelectedColorId(colorId);
    setStockLimitNotice(false);
    if (isTouchDevice) {
      setActiveMobileColorTooltip(colorName);
      if (tooltipTimeoutRef.current) {
        clearTimeout(tooltipTimeoutRef.current);
      }
      tooltipTimeoutRef.current = setTimeout(() => {
        setActiveMobileColorTooltip('');
      }, 2500);
    }
  };

  // Auto-center the image when zooming in
  useEffect(() => {
    if (showFullscreen && scrollRef.current) {
      const container = scrollRef.current;
      // Small timeout to wait for image resize/render
      setTimeout(() => {
        container.scrollLeft = (container.scrollWidth - container.clientWidth) / 2;
        container.scrollTop = (container.scrollHeight - container.clientHeight) / 2;
      }, 50);
    }
  }, [showFullscreen, isZoomed]);

  const { user, isAuthenticated, setPendingFavorite } = useAuthStore();
  const { addItem, openModal, items: cartItems } = useCartStore();

  const { data: product, isLoading } = useQuery({
    queryKey: ['product', id],
    queryFn: () => api.products.getBySlugOrId(id!),
    enabled: !!id,
    staleTime: 0,
  });

  const productId = product?.product_id;
  const isFavorite = !!(productId && user?.favorites?.includes(productId));

  const toggleFavorite = async () => {
    if (!productId) return;

    if (!isAuthenticated) {
      setPendingFavorite(productId);
      openModal({
        title: 'Inicia sesión',
        message: 'Inicia sesión para guardar tus favoritos y acceder a ellos desde cualquier dispositivo.',
        type: 'info'
      });
      return;
    }

    const currentFavorites = user?.favorites || [];
    const isFav = currentFavorites.includes(productId);
    const newFavorites = isFav
      ? currentFavorites.filter((favId) => favId !== productId)
      : [...currentFavorites, productId];

    try {
      if (isFav) {
        await api.favorites.remove(user!.customer_id, productId);
      } else {
        await api.favorites.add(user!.customer_id, productId);
      }

      useAuthStore.getState().updateUser({ favorites: newFavorites });

      if (!isFav) {
        openModal({
          title: 'Añadido a favoritos',
          message: 'El artículo se ha guardado en tu lista de deseos.',
          type: 'favorites'
        });
      }
    } catch (error) {
      console.error('Error updating favorites:', error);
    }
  };

  const { data: siblings } = useQuery({
    queryKey: ['product-siblings', productId, product?.category_id, product?.subcategory_id],
    queryFn: () =>
      api.products.getSiblings(
        productId!,
        product?.category_id?.toString(),
        product?.subcategory_id?.toString(),
      ),
    enabled: !!product && !!productId,
  });

  // Redirect UUID URLs antiguas → slug canónico (preserva query talla/color)
  useEffect(() => {
    if (!product?.slug || !id) return;
    if (!isProductUuid(id)) return;
    if (id === product.slug) return;
    const search = searchParams.toString();
    navigate(`${getProductPath(product)}${search ? `?${search}` : ''}`, { replace: true });
  }, [product, id, navigate, searchParams]);

  useEffect(() => {
    setSelectedSize('');
    setSelectedColorId(null);
    setStockLimitNotice(false);
    setGalleryLayout({ ready: false, isLandscape: false });
    setActiveImage(0);
  }, [id]);

  useEffect(() => {
    if (!product) return;

    const implicitSize = getOneSizeForProduct(product.variants);
    const sizeParam = searchParams.get('talla')?.trim();
    const colorParam = searchParams.get('color')?.trim();
    const sizes = getUniqueSizes(product.variants);
    const colors = product.colors || [];

    let nextSize = implicitSize ?? '';
    let nextColorId: number | null = null;

    const sizeParamNorm = normalizeSize(sizeParam);
    if (sizeParamNorm && sizes.some((s) => normalizeSize(s) === sizeParamNorm)) {
      nextSize = sizes.find((s) => normalizeSize(s) === sizeParamNorm) ?? nextSize;
    }

    const sizeForColor = nextSize || implicitSize || '';
    if (colorParam && sizeForColor) {
      const colorId = Number(colorParam);
      if (Number.isInteger(colorId) && hasStockForColor(product.variants, sizeForColor, colorId)) {
        nextColorId = colorId;
      }
    }

    // Un solo color con stock → preseleccionar (salvo que la URL ya fije otro válido)
    if (nextColorId == null && sizeForColor && hasColorVariants(product.variants)) {
      const inStockColors = colors.filter((c) =>
        hasStockForColor(product.variants, sizeForColor, Number(c.id)),
      );
      if (inStockColors.length === 1) {
        nextColorId = Number(inStockColors[0].id);
      }
    }

    if (!sizeParam && !colorParam && !implicitSize && nextColorId == null) return;

    if (nextSize) setSelectedSize(nextSize);
    if (nextColorId != null) setSelectedColorId(nextColorId);
  }, [product, searchParams]);

  // Al elegir un color, su foto; si no tiene o no hay color, la primera (por defecto)
  useEffect(() => {
    if (selectedColorId == null) return;
    const imageIdx = findImageIndexForColor(product?.image_color_ids, selectedColorId);
    changeActiveImage(imageIdx >= 0 ? imageIdx : 0);
  }, [selectedColorId, product?.image_color_ids, product?.product_id]);

  // Precargar dimensiones y solo revelar la foto cuando el aspect ya está aplicado
  useEffect(() => {
    if (!product) return;
    const images = product.images.length > 0 ? product.images : [PRODUCT_PLACEHOLDER];
    const src = images[activeImage] ?? images[0];
    if (!src) return;

    let cancelled = false;
    let revealFrame1 = 0;
    let revealFrame2 = 0;
    setGalleryLayout((prev) => ({ ...prev, ready: false }));

    const probe = new Image();
    probe.onload = () => {
      if (cancelled) return;
      const landscape = probe.naturalWidth > probe.naturalHeight;
      // Primero fijamos el contenedor; en el siguiente frame mostramos la imagen
      setGalleryLayout({
        ready: false,
        isLandscape: landscape,
        aspect: landscape ? `${probe.naturalWidth} / ${probe.naturalHeight}` : undefined,
      });
      revealFrame1 = requestAnimationFrame(() => {
        revealFrame2 = requestAnimationFrame(() => {
          if (cancelled) return;
          setGalleryLayout((prev) => ({ ...prev, ready: true }));
        });
      });
    };
    probe.onerror = () => {
      if (cancelled) return;
      console.error('Error loading image in ProductPage');
      setGalleryLayout({ ready: true, isLandscape: false, aspect: undefined });
    };
    probe.src = src;

    return () => {
      cancelled = true;
      if (revealFrame1) cancelAnimationFrame(revealFrame1);
      if (revealFrame2) cancelAnimationFrame(revealFrame2);
    };
  }, [product?.product_id, activeImage, product?.images]);

  // Save the last viewed product ID for scroll restoration
  useEffect(() => {
    if (product) {
      const categoryKey = product.category?.toLowerCase() || 'todas';
      const subKey = product.subcategory_id?.toString() || 'null';
      const key = `category-${categoryKey}-${subKey}`;
      sessionStorage.setItem(`lastId-${key}`, product.product_id);
    }
  }, [product]);

  if (isLoading) return (
    <div className="h-screen bg-accent flex flex-col items-center justify-center gap-8">
      <motion.div
        animate={{ 
          scale: [1, 1.15, 1.05, 1.3, 1],
          rotate: [0, -5, 5, -5, 0],
          opacity: [0.6, 1, 0.8, 1, 0.6]
        }}
        transition={{ 
          duration: 1.5, 
          repeat: Infinity,
          ease: "easeInOut",
          times: [0, 0.2, 0.4, 0.6, 1]
        }}
        className="relative"
      >
        <img src="/assets/logo/logo-corona.png" alt="Cargando..." className="w-16 h-16 object-contain" />
        <motion.div 
          animate={{ scale: [1, 2, 1], opacity: [0, 0.3, 0] }}
          transition={{ duration: 1.5, repeat: Infinity, times: [0, 0.5, 1] }}
          className="absolute inset-0 bg-primary/20 rounded-full blur-3xl"
        />
      </motion.div>
    </div>
  );
  if (!product || product.is_published === false) {
    return (
      <div className="h-screen flex flex-col items-center justify-center">
        <SeoHelmet
          title="Producto no encontrado"
          description="El producto que buscas no está disponible en Modas Me lo Merezco."
          path={id ? `/producto/${id}` : '/'}
          noindex
        />
        <p>Producto no encontrado</p>
      </div>
    );
  }

  const productPath = getProductPath(product);
  const displayImages = product.images.length > 0 ? product.images : [PRODUCT_PLACEHOLDER];
  const availableSizes = getUniqueSizes(product.variants);
  const oneSizeOnly = isOneSizeOnlyProduct(product.variants);
  const implicitSize = oneSizeOnly ? getOneSizeForProduct(product.variants) : null;
  const sizeForSelection = oneSizeOnly ? implicitSize : selectedSize;
  const catalogColors = product.colors || [];
  const requiresColor = hasColorVariants(product.variants);
  const productDescription = truncateDescription(
    product.description ||
      `${product.name}. Precio ${product.price.toFixed(2)} €. Compra online en Modas Me lo Merezco.`,
  );

  const totalStock = product.variants.reduce((acc, v) => acc + v.stock, 0);
  const soldOut = isProductSoldOut(product);
  const onOffer = hasActiveOffer(product);
  const compareAt = onOffer ? getProductCompareAtPrice(product) : null;
  const availabilitySchema =
    !soldOut && totalStock > 0
      ? 'https://schema.org/InStock'
      : 'https://schema.org/OutOfStock';

  const handleAddToCart = () => {
    if (!oneSizeOnly && !selectedSize) {
      openModal({
        title: 'Selecciona tu talla',
        message: 'Por favor, elige una talla antes de añadir el artículo a la cesta.',
        type: 'warning',
      });
      return;
    }
    if (requiresColor && selectedColorId == null) {
      openModal({
        title: 'Selecciona tu color',
        message: 'Por favor, elige un color antes de añadir el artículo a la cesta.',
        type: 'warning',
      });
      return;
    }
    const cartSize = sizeForSelection ?? selectedSize;
    const variant = findVariant(product.variants, cartSize, {
      colorId: requiresColor ? selectedColorId! : undefined,
    });
    if (!variant || variant.stock <= 0) {
      openModal({
        title: 'Sin stock',
        message: 'Esta combinación de talla y color no está disponible.',
        type: 'warning',
      });
      return;
    }
    const cartItemId = getCartItemKey(product.product_id, variant);
    const inCart = cartItems.find(
      (i) => getCartItemKey(i.product_id, i.selectedVariant) === cartItemId,
    );
    if (inCart && inCart.quantity >= variant.stock) {
      setStockLimitNotice(true);
      return;
    }
    const added = addItem(product, variant);
    if (!added) {
      setStockLimitNotice(true);
      return;
    }
    setStockLimitNotice(false);
  };

  return (
    <div className="bg-accent min-h-screen pt-6 pb-24 text-secondary lg:pt-10 lg:pb-16">
      <SeoHelmet
        title={product.name}
        description={productDescription}
        path={productPath}
        image={displayImages[0]}
        type="product"
        jsonLd={[
          {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              {
                '@type': 'ListItem',
                position: 1,
                name: 'Inicio',
                item: absoluteUrl('/'),
              },
              {
                '@type': 'ListItem',
                position: 2,
                name: product.category || 'Sin Categoría',
                item: absoluteUrl(`/categoria/${product.category?.toLowerCase() || 'todas'}`),
              },
              ...(product.subcategory
                ? [
                    {
                      '@type': 'ListItem',
                      position: 3,
                      name: product.subcategory,
                      item: absoluteUrl(
                        `/categoria/${product.category?.toLowerCase() || 'todas'}?sub=${product.subcategory_id}`,
                      ),
                    },
                    {
                      '@type': 'ListItem',
                      position: 4,
                      name: product.name,
                      item: absoluteUrl(productPath),
                    },
                  ]
                : [
                    {
                      '@type': 'ListItem',
                      position: 3,
                      name: product.name,
                      item: absoluteUrl(productPath),
                    },
                  ]),
            ],
          },
          {
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: product.name,
            description: productDescription,
            image: displayImages[0]?.startsWith('http')
              ? displayImages[0]
              : absoluteUrl(displayImages[0]),
            brand: {
              '@type': 'Brand',
              name: 'Modas Me lo Merezco',
            },
            offers: {
              '@type': 'Offer',
              priceCurrency: 'EUR',
              price: product.price,
              availability: availabilitySchema,
              url: absoluteUrl(productPath),
              shippingDetails: OFFER_SHIPPING_DETAILS,
              hasMerchantReturnPolicy: MERCHANT_RETURN_POLICY,
            },
          },
        ]}
      />
      <div className="max-w-[1800px] mx-auto px-4 sm:px-6 lg:px-12">
        {/* Breadcrumbs: en móvil solo volver + flechas para ahorrar altura */}
        <nav className="mb-2 flex items-center justify-between lg:mb-6">
          <div className="hidden lg:flex flex-wrap items-center gap-2 text-[10px] font-bold tracking-[0.2em] uppercase text-secondary/40">
            <Link to="/" state={{ fromProduct: true }} className="hover:text-secondary transition-colors">Inicio</Link>
            <ChevronRight className="w-3 h-3" />
            <Link 
              to={`/categoria/${product.category?.toLowerCase() || 'todas'}`} 
              state={{ fromProduct: true }}
              className="hover:text-secondary transition-colors"
            >
              {product.category || 'Sin Categoría'}
            </Link>
            <ChevronRight className="w-3 h-3" />
            {product.subcategory && (
              <>
                <Link 
                  to={`/categoria/${product.category.toLowerCase()}?sub=${product.subcategory_id}`} 
                  state={{ fromProduct: true }}
                  className="hover:text-secondary transition-colors"
                >
                  {product.subcategory}
                </Link>
                <ChevronRight className="w-3 h-3" />
              </>
            )}
            <span className="text-primary">{product.name}</span>
          </div>

          <button 
            onClick={() => navigate(-1)}
            className="group flex items-center gap-1.5 text-[10px] font-black tracking-[0.2em] text-secondary/60 uppercase transition-all hover:text-primary lg:hidden"
          >
            <ChevronRight className="h-4 w-4 rotate-180" />
            Volver
          </button>

          <div className="flex items-center gap-3 sm:gap-6 lg:gap-4">
            <div className="flex items-center gap-0.5 border-r border-secondary/10 pr-3 sm:gap-2 sm:pr-6 lg:pr-4">
              <Link 
                to={siblings?.prevSlug ? `/producto/${siblings.prevSlug}` : '#'}
                replace={true}
                className={`p-1 transition-all lg:p-1 ${!siblings?.prevSlug ? 'opacity-20 cursor-not-allowed' : 'hover:text-primary hover:bg-primary/5 rounded-full'}`}
                title="Producto Anterior"
              >
                <ChevronLeft className="h-5 w-5" />
              </Link>
              <Link 
                to={siblings?.nextSlug ? `/producto/${siblings.nextSlug}` : '#'}
                replace={true}
                className={`p-1 transition-all lg:p-1 ${!siblings?.nextSlug ? 'opacity-20 cursor-not-allowed' : 'hover:text-primary hover:bg-primary/5 rounded-full'}`}
                title="Siguiente Producto"
              >
                <ChevronRight className="h-5 w-5" />
              </Link>
            </div>

            <button 
              onClick={() => navigate(-1)}
              className="group hidden lg:flex items-center gap-2 text-[10px] font-black tracking-[0.3em] text-secondary/60 uppercase transition-all hover:text-primary"
            >
              <ChevronRight className="h-4 w-4 rotate-180 transition-transform group-hover:-translate-x-1" />
              Volver a la lista
            </button>
          </div>
        </nav>
        
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start lg:gap-16 xl:gap-20">
          {/* Left: Gallery — altura limitada en móvil para dejar sitio a talla/CTA */}
          <div className="flex flex-col gap-2 -mx-4 sm:-mx-6 lg:col-span-5 lg:mx-0 lg:items-center lg:gap-3">
            <div 
              className={`relative w-full cursor-pointer overflow-hidden bg-white touch-pan-y ${
                galleryLayout.isLandscape
                  ? 'h-[min(38dvh,260px)] lg:h-auto lg:max-w-full'
                  : 'h-[min(48dvh,380px)] lg:h-auto lg:aspect-3/4 lg:max-w-[min(100%,440px)]'
              }`}
              style={
                // En desktop horizontal: respetar proporción. En móvil la altura ya está limitada.
                galleryLayout.isLandscape && galleryLayout.aspect
                  ? { aspectRatio: galleryLayout.aspect }
                  : undefined
              }
              onClick={() => {
                if (galleryDidSwipe.current) {
                  galleryDidSwipe.current = false;
                  return;
                }
                setShowFullscreen(true);
              }}
              onTouchStart={(e) => {
                galleryTouchStartX.current = e.touches[0].clientX;
                galleryTouchStartY.current = e.touches[0].clientY;
                galleryDidSwipe.current = false;
              }}
              onTouchMove={(e) => {
                if (galleryTouchStartX.current === null || galleryTouchStartY.current === null) return;
                const dx = e.touches[0].clientX - galleryTouchStartX.current;
                const dy = e.touches[0].clientY - galleryTouchStartY.current;
                // Solo cuenta como swipe si el gesto es claramente horizontal.
                // Un scroll vertical (aunque derive un poco) no debe cambiar de foto.
                if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
                  galleryDidSwipe.current = true;
                }
              }}
              onTouchEnd={(e) => {
                const startX = galleryTouchStartX.current;
                const startY = galleryTouchStartY.current;
                galleryTouchStartX.current = null;
                galleryTouchStartY.current = null;
                if (startX === null || startY === null || displayImages.length <= 1) return;
                const deltaX = e.changedTouches[0].clientX - startX;
                const deltaY = e.changedTouches[0].clientY - startY;
                const threshold = 40;
                if (Math.abs(deltaX) > threshold && Math.abs(deltaX) > Math.abs(deltaY)) {
                  galleryDidSwipe.current = true;
                  if (deltaX < 0) {
                    changeActiveImage((prev) => (prev === displayImages.length - 1 ? 0 : prev + 1));
                  } else {
                    changeActiveImage((prev) => (prev === 0 ? displayImages.length - 1 : prev - 1));
                  }
                }
              }}
              onTouchCancel={() => {
                galleryTouchStartX.current = null;
                galleryTouchStartY.current = null;
              }}
            >
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <motion.img
                  src="/assets/logo/logo-corona.png"
                  alt=""
                  className="w-14 h-14 object-contain"
                  animate={{
                    scale: [1, 1.12, 1],
                    opacity: galleryLayout.ready
                      ? [0.08, 0.16, 0.08]
                      : [0.22, 0.42, 0.22],
                  }}
                  transition={{
                    duration: 1.8,
                    repeat: Infinity,
                    ease: 'easeInOut',
                  }}
                />
              </div>
              {galleryLayout.ready && (
                <motion.img
                  key={activeImage}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.25 }}
                  src={displayImages[activeImage]}
                  alt={product.name}
                  draggable={false}
                  className={`relative z-[1] h-full w-full select-none ${
                    galleryLayout.isLandscape
                      ? 'object-contain'
                      : 'object-cover object-center lg:object-top'
                  } ${soldOut ? 'grayscale-[0.25]' : ''}`}
                  loading="eager"
                  fetchPriority="high"
                />
              )}

              {soldOut && galleryLayout.ready && (
                <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                  <div className="absolute inset-0 bg-black/40" />
                  <span className="relative px-8 py-3 bg-black/85 text-white text-sm sm:text-base font-black uppercase tracking-[0.4em] italic shadow-xl">
                    Agotado
                  </span>
                </div>
              )}

              {/* Favorito: en móvil, esquina superior de la imagen */}
              <button
                type="button"
                aria-label={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleFavorite();
                }}
                className={`lg:hidden absolute top-3 right-3 z-30 rounded-full p-2.5 transition-all ${
                  isFavorite
                    ? 'bg-primary text-white shadow-lg shadow-primary/30'
                    : 'bg-black/45 text-white hover:bg-black/60'
                }`}
              >
                <Heart className={`h-5 w-5 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
              
              {galleryLayout.ready && (
                <div className="absolute bottom-4 right-4 w-1/6 max-w-[120px] pointer-events-none opacity-60 select-none z-10">
                  <img 
                    src="/LOGO%20MELOMEREZCO%20corona%20blanco.png" 
                    alt="" 
                    className="w-full h-auto drop-shadow-lg" 
                  />
                </div>
              )}

              {displayImages.length > 1 && (
                <div className="lg:hidden absolute bottom-3 left-1/2 -translate-x-1/2 z-10 pointer-events-none">
                  <span className="rounded-full bg-black/40 px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-white">
                    {activeImage + 1}/{displayImages.length}
                  </span>
                </div>
              )}
            </div>
            <div className={`hidden w-full gap-2 overflow-x-auto pb-1 lg:flex lg:justify-center ${
              galleryLayout.isLandscape ? 'max-w-full' : 'max-w-[min(100%,440px)]'
            }`}>
              {displayImages.map((img: string, idx: number) => (
                <div 
                  key={idx}
                  onClick={() => changeActiveImage(idx)}
                  className={`h-16 w-14 shrink-0 cursor-pointer overflow-hidden border-2 transition-all ${activeImage === idx ? 'border-primary opacity-100' : 'border-transparent opacity-50 hover:opacity-75'}`}
                >
                  <img src={img} alt="" loading="lazy" width={56} height={64} className="h-full w-full object-cover" />
                </div>
              ))}
            </div>
          </div>

          {/* Right: Info */}
          <div className="flex flex-col justify-center lg:col-span-7 lg:justify-start">
            <div className="mb-3 border-b border-secondary/5 pb-3 lg:mb-5 lg:pb-5">
              <div className="flex items-end gap-3">
                <div className="min-w-0 flex-1">
                  <span className="mb-1 block text-[10px] font-black tracking-[0.3em] text-primary uppercase lg:mb-2 lg:text-xs lg:tracking-[0.4em]">{product.category}</span>
                  <h1 className="mb-1.5 text-xl leading-none font-black tracking-tighter uppercase italic sm:text-2xl lg:mb-3 lg:text-4xl xl:text-5xl">{product.name}</h1>
                  {onOffer && (
                    <span className="mb-1.5 inline-block bg-primary text-white text-[9px] font-bold px-2.5 py-0.5 uppercase tracking-widest italic lg:mb-3 lg:text-[10px] lg:px-3 lg:py-1">
                      Rebajas
                    </span>
                  )}
                  <div className="flex flex-wrap items-baseline gap-2 lg:gap-3">
                    {compareAt != null && (
                      <p className="text-base font-light text-secondary/40 line-through lg:text-lg">
                        {formatEur(compareAt)}
                      </p>
                    )}
                    <p className="text-xl font-light text-secondary lg:text-2xl">
                      {formatEur(product.price)}
                    </p>
                  </div>
                </div>
                {/* Móvil: CTA alineado con nombre/precio */}
                {!soldOut && (
                  <Button
                    size="lg"
                    className="lg:hidden shrink-0 self-end bg-primary px-3.5 py-3 text-[11px] font-black tracking-wider text-white uppercase italic shadow-xl shadow-primary/20 hover:bg-primary-dark"
                    onClick={handleAddToCart}
                  >
                    <ShoppingBag className="mr-1.5 h-4 w-4" /> Cesta
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-3 lg:space-y-5">
              {soldOut ? (
                <div className="space-y-3 lg:space-y-4">
                  <p className="text-xs font-bold tracking-widest text-secondary/60 uppercase lg:text-sm">
                    Este artículo está agotado y no se puede comprar en este momento.
                  </p>
                  <Button
                    size="lg"
                    disabled
                    className="w-full cursor-not-allowed py-3.5 text-sm font-black tracking-widest uppercase italic opacity-60 lg:text-sm"
                  >
                    Agotado
                  </Button>
                </div>
              ) : (
              <>
              {oneSizeOnly ? (
                <div>
                  <div className="mb-1.5 lg:mb-2.5">
                    <h4 className="text-[10px] font-black tracking-[0.3em] uppercase">Talla</h4>
                  </div>
                  <div
                    className="inline-flex cursor-default border border-secondary/20 bg-secondary/10 px-5 py-2.5 text-xs font-black tracking-widest text-secondary uppercase select-none lg:px-6"
                    aria-label="Talla única"
                  >
                    Talla única
                  </div>
                </div>
              ) : (
                <div>
                  <div className="mb-1.5 lg:mb-2.5">
                    <h4 className="text-[10px] font-black tracking-[0.3em] uppercase">Seleccionar Talla</h4>
                  </div>
                  <div className="grid max-w-md grid-cols-4 gap-1.5 lg:gap-2">
                    {availableSizes.map((size) => {
                      const isOutOfStock = !hasStockForSize(product.variants, size);
                      return (
                        <button
                          key={size}
                          disabled={isOutOfStock}
                          onClick={() => handleSizeSelect(size)}
                          className={`relative overflow-hidden border py-2.5 text-xs font-black tracking-widest transition-all
                            ${selectedSize === size 
                              ? 'border-secondary bg-secondary text-white shadow-xl' 
                              : isOutOfStock 
                                ? 'cursor-not-allowed border-secondary/5 text-secondary/40 opacity-40 grayscale' 
                                : 'border-secondary/10 bg-transparent text-secondary hover:border-secondary'
                            }`}
                        >
                          {normalizeSize(size)}
                          {isOutOfStock && (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <div className="h-px w-[120%] -rotate-45 bg-secondary/30" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {requiresColor && (
                <div>
                  <div className="mb-1.5 lg:mb-2.5">
                    <h4 className="text-[10px] font-black tracking-[0.3em] uppercase">
                      Color
                      {selectedColorId != null && (
                        <span className="ml-2 font-bold tracking-[0.15em] text-secondary/50 normal-case">
                          · {getColorDisplayName(
                            catalogColors.find((c) => Number(c.id) === selectedColorId)?.name || '',
                            product.name,
                          )}
                        </span>
                      )}
                    </h4>
                  </div>
                  <div className="flex flex-wrap gap-2.5 lg:gap-3">
                    {catalogColors.map((c: Color) => {
                      const colorLabel = getColorDisplayName(c.name, product.name);
                      const colorOutOfStock =
                        !!sizeForSelection &&
                        !hasStockForColor(product.variants, sizeForSelection, c.id);
                      const waitingForSize = !oneSizeOnly && !selectedSize;
                      const colorDisabled = waitingForSize || colorOutOfStock;
                      return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={colorDisabled}
                        onClick={() => !colorDisabled && handleColorSelect(Number(c.id), colorLabel)}
                        className={`relative group shrink-0 ${colorDisabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                        title={colorOutOfStock ? `${colorLabel} — Agotado` : colorLabel}
                        aria-label={colorOutOfStock ? `${colorLabel}, agotado` : colorLabel}
                      >
                        <ColorSwatch
                          color={{ ...c, name: colorLabel }}
                          className={`block size-8 overflow-hidden rounded-full shadow-md outline outline-2 outline-offset-2 transition-[transform,outline-color] duration-300 active:scale-95 ${
                            selectedColorId === Number(c.id)
                              ? 'outline-primary'
                              : 'outline-transparent group-hover:outline-secondary/40'
                          } ${colorDisabled ? '' : 'group-hover:scale-105'}`}
                        />
                        {colorOutOfStock && (
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-white/70">
                            <span className="rounded bg-secondary px-1 py-0.5 text-[7px] font-black tracking-wider text-white uppercase leading-none">
                              Agotado
                            </span>
                          </span>
                        )}
                        {/* Tooltip debajo para no tapar el título «Color» */}
                        <span className={`pointer-events-none absolute top-full left-1/2 z-10 mt-2 -translate-x-1/2 rounded-lg bg-secondary px-3 py-1.5 text-[9px] font-bold tracking-wider text-white uppercase whitespace-nowrap shadow-lg transition-opacity duration-200
                          ${(isTouchDevice && activeMobileColorTooltip === colorLabel) 
                            ? 'opacity-100' 
                            : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          {colorOutOfStock ? `${colorLabel} · Agotado` : colorLabel}
                        </span>
                      </button>
                    );
                    })}
                  </div>
                  {!oneSizeOnly && !selectedSize && (
                    <p className="mt-1.5 text-[9px] font-bold tracking-widest text-secondary/40 uppercase lg:mt-2">
                      Elige una talla para ver los colores disponibles
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5 lg:space-y-2">
              {/* Desktop: CTA + favorito; en móvil el CTA va con nombre/precio y el corazón en la imagen */}
              <div className="hidden gap-3 lg:flex">
                <Button 
                  size="lg" 
                  className="flex-1 bg-primary py-3.5 text-sm font-black tracking-widest text-white uppercase italic shadow-xl shadow-primary/20 hover:bg-primary-dark"
                  onClick={handleAddToCart}
                >
                  <ShoppingBag className="mr-2 h-5 w-5" /> Añadir a la Cesta
                </Button>
                <button 
                  type="button"
                  onClick={() => void toggleFavorite()}
                  className={`rounded-xl border border-secondary/10 p-3.5 transition-all group ${isFavorite ? 'border-primary bg-primary text-white shadow-lg shadow-primary/20' : 'hover:bg-secondary hover:text-white'}`}
                >
                  <Heart className={`h-5 w-5 ${isFavorite ? 'fill-current' : 'group-hover:fill-current'}`} />
                </button>
              </div>
              {stockLimitNotice && (
                <p className="text-[9px] font-bold tracking-wide text-primary uppercase">
                  No queda más stock de esta talla/color
                </p>
              )}
              </div>
              </>
              )}

              {product.details?.trim() && (
                <div className="border-t border-secondary/5 pt-4 lg:pt-5">
                  <h4 className="mb-2 text-[10px] font-black tracking-[0.3em] uppercase lg:mb-3">Detalles</h4>
                  <p className="text-xs leading-relaxed whitespace-pre-line text-secondary/70 lg:text-sm">
                    {product.details.trim()}
                  </p>
                </div>
              )}

              <div className="border-t border-secondary/5 pt-4 lg:pt-5">
                <button 
                  onClick={() => {
                    const shareData = {
                      title: product.name,
                      text: `Mira esta pieza de Modas Me lo Merezco: ${product.name}`,
                      url: window.location.href,
                    };

                    if (navigator.share) {
                      navigator.share(shareData).catch(() => {
                        navigator.clipboard.writeText(window.location.href);
                      });
                    } else {
                      navigator.clipboard.writeText(window.location.href);
                      openModal({
                        title: 'Enlace copiado',
                        message: 'El enlace del producto se ha copiado al portapapeles.',
                        type: 'info'
                      });
                    }
                  }}
                  className="group flex w-full items-center justify-center gap-3 rounded-2xl border border-secondary/10 py-3 transition-all hover:border-secondary hover:bg-secondary/5"
                >
                  <Share2 className="h-4 w-4 text-secondary/40 transition-colors group-hover:text-primary lg:h-5 lg:w-5" />
                  <span className="text-[10px] font-black tracking-[0.3em] text-secondary/40 uppercase transition-colors group-hover:text-secondary">Compartir esta pieza</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Image Modal */}
      {showFullscreen && (
        <div 
          ref={scrollRef}
          className="fixed inset-0 z-100 bg-black/95 overflow-auto cursor-default"
          onClick={() => { setShowFullscreen(false); setIsZoomed(false); }}
        >
          {/* Close Button */}
          <button 
            type="button"
            aria-label="Cerrar"
            onClick={(e) => {
              e.stopPropagation();
              setShowFullscreen(false);
              setIsZoomed(false);
            }}
            className="fixed top-4 right-4 z-120 rounded-full bg-white/5 p-2.5 text-white transition-all hover:bg-white/10 sm:top-6 sm:right-6 sm:p-4"
          >
            <X className="h-5 w-5 stroke-[2.5] sm:h-6 sm:w-6" />
          </button>

          {/* Navigation Arrows (Desktop) */}
          {!isZoomed && product.images.length > 1 && (
            <>
              <button 
                onClick={(e) => { e.stopPropagation(); changeActiveImage(prev => prev === 0 ? product.images.length - 1 : prev - 1); }}
                className="fixed left-6 top-1/2 -translate-y-1/2 p-4 bg-white/5 hover:bg-white/10 rounded-full text-white transition-all z-110"
              >
                <ChevronRight className="w-8 h-8 rotate-180" />
              </button>
              <button 
                onClick={(e) => { e.stopPropagation(); changeActiveImage(prev => prev === product.images.length - 1 ? 0 : prev + 1); }}
                className="fixed right-6 top-1/2 -translate-y-1/2 p-4 bg-white/5 hover:bg-white/10 rounded-full text-white transition-all z-110"
              >
                <ChevronRight className="w-8 h-8" />
              </button>
            </>
          )}


          <div 
            className={`min-h-full min-w-full flex items-center justify-center ${isZoomed ? 'w-[200vw] h-[200vh]' : ''}`}
          >
            <div 
              className={`relative ${isZoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
              onClick={(e) => { e.stopPropagation(); setIsZoomed(!isZoomed); }}
            >
              <AnimatePresence mode="wait">
                <motion.img 
                  key={activeImage}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  src={displayImages[activeImage]} 
                  alt={product.name}
                  className={`transition-all duration-500 shadow-2xl rounded-sm ${isZoomed ? 'max-w-none w-[130vw] md:w-[95vw]' : 'max-w-[90vw] max-h-[85vh] object-contain'}`}
                />
              </AnimatePresence>
              {/* Watermark */}
              <div className={`absolute pointer-events-none opacity-40 select-none transition-none ${isZoomed ? 'bottom-32 right-16 w-32 md:w-48' : 'bottom-6 right-6 w-20 md:w-32'}`}>
                <img src="/LOGO%20MELOMEREZCO%20corona%20blanco.png" alt="" className="w-full h-auto" />
              </div>
            </div>
          </div>

          {/* Thumbnails row */}
          {!isZoomed && product.images.length > 1 && (
            <div className="fixed bottom-12 left-1/2 -translate-x-1/2 flex gap-3 px-6 py-4 bg-black/40 backdrop-blur-md rounded-2xl z-120">
              {product.images.map((img: string, idx: number) => (
                <button
                  key={idx}
                  onClick={(e) => { e.stopPropagation(); changeActiveImage(idx); }}
                  className={`w-12 h-16 rounded-lg overflow-hidden border-2 transition-all ${activeImage === idx ? 'border-primary scale-110 shadow-lg' : 'border-transparent opacity-40 hover:opacity-100'}`}
                >
                  <img src={img} alt="" loading="lazy" width={48} height={64} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ProductPage;
