
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Check, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from "@/lib/api";
import { ProductCard } from "@/components/shop/ProductCard";
import type { Product, Subcategory, Label } from '@/types';
import { useScrollRestoration } from "@/lib/useScrollRestoration";
import { SeoHelmet } from '@/components/seo/SeoHelmet';
import { absoluteUrl, truncateDescription } from '@/lib/seo/constants';

/** Navbar h-20: el sentinel deja de intersectar al pasar debajo del nav */
const NAV_OFFSET_ROOT_MARGIN = '-80px 0px 0px 0px';
const FILTER_EASE = [0.22, 1, 0.36, 1] as const;
const FILTER_PANEL_TRANSITION = { duration: 0.18, ease: FILTER_EASE } as const;
const FILTER_STRIP_TRANSITION = { duration: 0.28, ease: FILTER_EASE } as const;

function parseIdParam(value: string | null): number | null {
  if (!value) return null;
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

type FilterOption = {
  id: number | null;
  label: string;
  selected: boolean;
  onSelect: () => void;
};

function MobileFilterSheet({
  open,
  title,
  options,
  onClose,
}: {
  open: boolean;
  title: string;
  options: FilterOption[];
  onClose: () => void;
}) {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="md:hidden" key={title}>
          <motion.div
            key={`${title}-backdrop`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-sm"
            aria-hidden
          />
          <motion.div
            key={`${title}-sheet`}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="fixed inset-x-0 bottom-0 z-[201] max-h-[75vh] bg-white rounded-t-3xl shadow-2xl flex flex-col pointer-events-auto"
          >
            <div className="flex justify-center pt-3 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-secondary/15" />
            </div>
            <div className="flex items-center justify-between px-6 pb-4 pt-2 border-b border-secondary/5 shrink-0">
              <h2 className="text-[11px] font-black uppercase tracking-[0.3em] text-secondary">
                {title}
              </h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={onClose}
                className="p-2 rounded-full hover:bg-secondary/5 transition-colors"
              >
                <X className="w-5 h-5 text-secondary" />
              </button>
            </div>
            <div className="overflow-y-auto overscroll-contain px-3 py-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-1">
              {options.map((opt) => (
                <button
                  key={opt.id ?? 'all'}
                  type="button"
                  onClick={opt.onSelect}
                  className={`w-full flex items-center justify-between px-5 py-4 text-[11px] font-black uppercase tracking-[0.2em] transition-colors rounded-2xl ${
                    opt.selected
                      ? 'text-primary bg-primary/5'
                      : 'text-secondary hover:bg-gray-50'
                  }`}
                >
                  {opt.label}
                  {opt.selected && <Check className="w-3.5 h-3.5" />}
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

const CategoryPage: React.FC = () => {
  const { category } = useParams<{ category: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const subQuery = searchParams.get('sub');
  const labelQuery = searchParams.get('label');

  // Fuente única de verdad: query params (evita carrera selected* vs URL)
  // `sub` puede ser id numérico o slug de nombre (p. ej. ?sub=bolsos)
  const selectedSubFromId = parseIdParam(subQuery);
  const selectedLabel = parseIdParam(labelQuery);
  const subSlug =
    selectedSubFromId == null && subQuery?.trim()
      ? subQuery.trim().toLowerCase()
      : null;
  // Clave de sesión estable aunque `sub` sea slug (antes de resolver id)
  const urlFilterKey = `${subQuery ?? 'null'}-${selectedLabel ?? 'null'}`;

  const wasRestored = React.useRef(false);
  const lastFilterKey = React.useRef(`${category}-${urlFilterKey}`);
  const allProductsLengthRef = React.useRef(0);

  const [page, setPage] = useState(() => {
    const savedPage = sessionStorage.getItem(`page-${category}-${urlFilterKey}`);
    return savedPage ? parseInt(savedPage, 10) : 1;
  });

  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileLabelMenuOpen, setIsMobileLabelMenuOpen] = useState(false);
  /** Header in-flow totalmente oculto */
  const [isPastHeader, setIsPastHeader] = useState(false);
  /** Chrome sticky visible (incluye salida animada tras isPastHeader=false) */
  const [stickyChrome, setStickyChrome] = useState(false);
  /** Panel de filtros abierto en overlay (solo con franja fija) */
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);
  const mobileHeaderBlockRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = mobileHeaderBlockRef.current;
    if (!el) return;

    const io = new IntersectionObserver(
      ([entry]) => {
        // threshold 0: past solo cuando no queda ningún píxel visible bajo el navbar
        const past = !entry.isIntersecting;
        setIsPastHeader(past);
        if (past) setStickyChrome(true);
        if (!past) setIsOverlayOpen(false);
      },
      { root: null, rootMargin: NAV_OFFSET_ROOT_MARGIN, threshold: 0 },
    );

    io.observe(el);
    return () => io.disconnect();
  }, [category]);

  useEffect(() => {
    setIsOverlayOpen(false);
    setIsPastHeader(false);
    setStickyChrome(false);
  }, [category]);

  // Quita el borde/fondo del navbar mientras la franja (o su fade-out) está activa
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => {
      if (stickyChrome && mq.matches) {
        root.setAttribute('data-category-filters-sticky', '');
      } else {
        root.removeAttribute('data-category-filters-sticky');
      }
    };
    sync();
    mq.addEventListener('change', sync);
    return () => {
      mq.removeEventListener('change', sync);
      root.removeAttribute('data-category-filters-sticky');
    };
  }, [stickyChrome]);

  allProductsLengthRef.current = allProducts.length;

  React.useEffect(() => {
    const anyOpen = isMobileMenuOpen || isMobileLabelMenuOpen;
    const googleBadge = document.getElementById('google-merchantwidget-iframe-wrapper');

    if (anyOpen) {
      document.body.style.overflow = 'hidden';
      // El iframe de Google Merchant usa z-index muy alto; ocultarlo como en checkout
      if (googleBadge) {
        googleBadge.style.setProperty('display', 'none', 'important');
        googleBadge.setAttribute('aria-hidden', 'true');
      }
    } else {
      document.body.style.overflow = '';
      if (googleBadge) {
        googleBadge.style.removeProperty('display');
        googleBadge.removeAttribute('aria-hidden');
      }
    }
    return () => {
      document.body.style.overflow = '';
      if (googleBadge) {
        googleBadge.style.removeProperty('display');
        googleBadge.removeAttribute('aria-hidden');
      }
    };
  }, [isMobileMenuOpen, isMobileLabelMenuOpen]);

  const pageSize = 12;

  const { data: categoryData } = useQuery({
    queryKey: ['category-info', category],
    queryFn: () => api.categories.getByName(category!),
    enabled: !!category
  });

  const categoryId = categoryData?.id;

  const { data: subcategories } = useQuery<Subcategory[]>({
    queryKey: ['subcategories', categoryId],
    queryFn: () => api.categories.getSubcategories(categoryId!),
    enabled: !!categoryId
  });

  const selectedSub =
    selectedSubFromId ??
    (subSlug
      ? subcategories?.find((s) => s.name.trim().toLowerCase() === subSlug)?.id ?? null
      : null);
  const filterKey = urlFilterKey;

  const applyFilters = (subId: number | null, labelId: number | null) => {
    if (subId === selectedSub && labelId === selectedLabel) return;

    const nextKey = `${subId ?? 'null'}-${labelId ?? 'null'}`;
    const params = new URLSearchParams();
    if (subId) params.set('sub', subId.toString());
    if (labelId) params.set('label', labelId.toString());

    sessionStorage.setItem(`page-${category}-${nextKey}`, '1');
    setPage(1);
    setAllProducts([]);
    wasRestored.current = false;
    setSearchParams(params);
  };

  // Al cambiar categoría/filtros: reset de lista y página (o restauración)
  React.useEffect(() => {
    if (lastFilterKey.current === `${category}-${filterKey}`) return;
    lastFilterKey.current = `${category}-${filterKey}`;

    const saved = sessionStorage.getItem(`page-${category}-${filterKey}`);
    setPage(saved ? parseInt(saved, 10) : 1);
    setAllProducts([]);
    wasRestored.current = false;
  }, [category, filterKey]);

  React.useEffect(() => {
    sessionStorage.setItem(`page-${category}-${filterKey}`, page.toString());
  }, [category, filterKey, page]);

  const handleSubChange = (subId: number | null) => {
    const id = subId == null ? null : Number(subId);
    const next = id !== null && selectedSub === id ? null : id;
    applyFilters(next, selectedLabel);
    setIsMobileMenuOpen(false);
  };

  const handleLabelChange = (labelId: number | null) => {
    const id = labelId == null ? null : Number(labelId);
    const next = id !== null && selectedLabel === id ? null : id;
    applyFilters(selectedSub, next);
    setIsMobileLabelMenuOpen(false);
  };

  const { data: shopLabels } = useQuery<Label[]>({
    queryKey: ['labels'],
    queryFn: () => api.labels.getAll(),
  });

  const { data: productsData, isLoading, isFetching } = useQuery<{ products: Product[], total: number }>({
    queryKey: ['products', categoryId, selectedSub, selectedLabel, page],
    queryFn: () => {
      const isRestoring = page > 1 && allProductsLengthRef.current === 0;
      const actualPage = isRestoring ? 1 : page;
      const actualPageSize = isRestoring ? page * pageSize : pageSize;

      const catId = category?.toLowerCase() === 'todas' ? undefined : categoryId?.toString();

      return api.products.getAll(
        catId,
        selectedSub?.toString(),
        actualPage,
        actualPageSize,
        true,
        undefined,
        undefined,
        selectedLabel != null ? [selectedLabel] : undefined
      );
    },
    enabled:
      (category?.toLowerCase() === 'todas' || !!categoryId) &&
      (!subSlug || subcategories !== undefined),
    staleTime: 1000 * 60 * 5,
  });

  const products = productsData?.products;

  const restorationTrigger = allProducts.length;
  useScrollRestoration(
    `category-${category}-${filterKey}`,
    restorationTrigger
  );

  // Rellena/reemplaza la lista acumulada. Depende de filterKey para no quedarse
  // vacía si otro efecto limpia allProducts con la misma caché de React Query.
  React.useEffect(() => {
    if (!products) return;

    setAllProducts((prev) => {
      if (prev.length === 0 || page === 1) {
        if (products.length > pageSize) wasRestored.current = true;
        return products;
      }

      const existingIds = new Set(prev.map((p) => p.product_id));
      const newItems = products.filter((p) => !existingIds.has(p.product_id));
      if (newItems.length === 0) return prev;
      return [...prev, ...newItems];
    });
  }, [products, page, filterKey, pageSize]);

  // Si allProducts se vació en un render intermedio pero la query ya tiene datos, mostrarlos
  const visibleProducts =
    allProducts.length > 0 ? allProducts : page === 1 && products ? products : allProducts;

  const hasMore = productsData ? visibleProducts.length < productsData.total : false;

  const showEmptyState =
    !isLoading && !isFetching && !!productsData && visibleProducts.length === 0;

  const categoryTitle = categoryData?.name || category || 'Categoría';
  const categoryDescription = truncateDescription(
    `Descubre ${categoryTitle.toLowerCase()} en Modas Me lo Merezco. Moda para mujer con envío gratuito desde 50 €.`,
  );

  const mobileFiltersBody = (
    <>
      <h1 className="text-[9vw] font-black tracking-tighter uppercase italic mb-2 leading-none">
        {category}
      </h1>

      {subcategories && subcategories.length > 0 && (
        <div className="mt-2">
          <div className="max-w-[280px] mx-auto">
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(true);
                setIsMobileLabelMenuOpen(false);
              }}
              className="w-full bg-accent-dark border border-secondary/10 px-4 py-2.5 text-[10px] font-black uppercase tracking-[0.3em] flex items-center justify-between group hover:border-primary/50 transition-all rounded-xl"
            >
              <span className="flex-1 text-center">
                {selectedSub
                  ? subcategories.find((s) => s.id === selectedSub)?.name.toUpperCase()
                  : 'TODAS LAS PIEZAS'}
              </span>
              <ChevronDown className="w-4 h-4 text-primary" />
            </button>
          </div>
        </div>
      )}

      {shopLabels && shopLabels.length > 0 && (
        <div className="mt-2">
          <div className="max-w-[280px] mx-auto">
            <button
              type="button"
              onClick={() => {
                setIsMobileLabelMenuOpen(true);
                setIsMobileMenuOpen(false);
              }}
              className="w-full bg-accent-dark border border-secondary/10 px-4 py-2.5 text-[10px] font-black uppercase tracking-[0.3em] flex items-center justify-between rounded-xl"
            >
              <span className="flex-1 text-center">
                {selectedLabel
                  ? shopLabels.find((l) => l.id === selectedLabel)?.name.toUpperCase()
                  : 'TODAS LAS ETIQUETAS'}
              </span>
              <ChevronDown className="w-4 h-4 text-primary" />
            </button>
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="bg-accent min-h-screen pb-24 md:pt-12 md:pb-32 text-secondary">
      <SeoHelmet
        title={categoryTitle}
        description={categoryDescription}
        path={`/categoria/${category}`}
        jsonLd={{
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
              name: categoryTitle,
              item: absoluteUrl(`/categoria/${category}`),
            },
          ],
        }}
      />

      {/* Desktop */}
      <header className="hidden md:block max-w-[1800px] mx-auto px-6 lg:px-12 mb-20 text-center">
        <h1 className="text-5xl lg:text-6xl font-black tracking-tighter uppercase italic mb-6 leading-none">
          {category}
        </h1>

        {subcategories && subcategories.length > 0 && (
          <div className="mt-12">
            <div className="flex flex-wrap justify-center gap-4">
              <button
                onClick={() => handleSubChange(null)}
                className={`px-8 py-3 text-[10px] font-black uppercase tracking-[0.3em] border transition-all duration-300 rounded-full ${!selectedSub ? 'bg-primary border-primary text-white shadow-xl shadow-primary/20' : 'border-secondary/10 hover:border-secondary hover:translate-y-[-2px]'}`}
              >
                Todo
              </button>
              {subcategories.map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => handleSubChange(sub.id)}
                  className={`px-8 py-3 text-[10px] font-black uppercase tracking-[0.3em] border transition-all duration-300 rounded-full ${selectedSub === sub.id ? 'bg-primary border-primary text-white shadow-xl shadow-primary/20' : 'border-secondary/10 hover:border-secondary hover:translate-y-[-2px]'}`}
                >
                  {sub.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {shopLabels && shopLabels.length > 0 && (
          <div className="mt-10">
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => handleLabelChange(null)}
                className={`px-6 py-2.5 text-[10px] font-black uppercase tracking-[0.25em] border rounded-full transition-all ${!selectedLabel ? 'bg-secondary border-secondary text-white' : 'border-secondary/10 hover:border-secondary'}`}
              >
                Todas
              </button>
              {shopLabels.map((label) => (
                <button
                  key={label.id}
                  type="button"
                  onClick={() => handleLabelChange(Number(label.id))}
                  className={`px-6 py-2.5 text-[10px] font-black uppercase tracking-[0.25em] border rounded-full transition-all ${selectedLabel === Number(label.id) ? 'bg-secondary border-secondary text-white' : 'border-secondary/10 hover:border-secondary'}`}
                >
                  {label.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* Móvil: header en el flujo. Franja fija solo cuando este bloque ya no se ve. */}
      <div ref={mobileHeaderBlockRef} className="md:hidden max-w-[1800px] mx-auto px-6 pt-3 pb-4 text-center">
        {mobileFiltersBody}
      </div>

      <AnimatePresence
        initial={false}
        onExitComplete={() => {
          if (!isPastHeader) setStickyChrome(false);
        }}
      >
        {isPastHeader && (
          <motion.div
            key="category-sticky-strip"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={FILTER_STRIP_TRANSITION}
            className="md:hidden fixed top-0 inset-x-0 z-40 bg-accent/80 backdrop-blur-md border-b border-secondary/3 pointer-events-none"
          >
            {/* Misma capa que el navbar: sin corte entre ambos */}
            <div className="h-20" aria-hidden />
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 32, opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={FILTER_STRIP_TRANSITION}
              className="relative overflow-hidden pointer-events-auto"
            >
              {!isOverlayOpen && (
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...FILTER_STRIP_TRANSITION, delay: 0.04 }}
                  onClick={() => setIsOverlayOpen(true)}
                  aria-expanded={false}
                  aria-label="Mostrar filtros"
                  className="absolute right-2 bottom-0.5 z-20 p-1.5 rounded-full text-black hover:text-black/70 active:scale-95 transition-colors"
                >
                  <ChevronDown className="w-4 h-4" strokeWidth={2.5} />
                </motion.button>
              )}
            </motion.div>

            <AnimatePresence initial={false}>
              {isOverlayOpen && (
                <motion.div
                  key="category-filters-overlay"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={FILTER_PANEL_TRANSITION}
                  className="overflow-hidden pointer-events-auto -mt-8"
                >
                  <div className="relative max-w-[1800px] mx-auto px-6 pt-3 pb-3 text-center">
                    {mobileFiltersBody}
                    <button
                      type="button"
                      onClick={() => setIsOverlayOpen(false)}
                      aria-expanded
                      aria-label="Ocultar filtros"
                      className="absolute right-1 bottom-1 z-20 p-1.5 rounded-full text-black hover:text-black/70 active:scale-95 transition-colors"
                    >
                      <ChevronDown className="w-4 h-4 rotate-180" strokeWidth={2.5} />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="max-w-[1800px] mx-auto px-6 lg:px-12 pt-2 md:pt-0">
        <MobileFilterSheet
          open={isMobileMenuOpen}
          title="Piezas"
          onClose={() => setIsMobileMenuOpen(false)}
          options={[
            {
              id: null,
              label: 'Todas las piezas',
              selected: !selectedSub,
              onSelect: () => handleSubChange(null),
            },
            ...(subcategories ?? []).map((sub) => ({
              id: sub.id,
              label: sub.name,
              selected: selectedSub === sub.id,
              onSelect: () => handleSubChange(sub.id),
            })),
          ]}
        />

        <MobileFilterSheet
          open={isMobileLabelMenuOpen}
          title="Etiquetas"
          onClose={() => setIsMobileLabelMenuOpen(false)}
          options={[
            {
              id: null,
              label: 'Todas',
              selected: !selectedLabel,
              onSelect: () => handleLabelChange(null),
            },
            ...(shopLabels ?? []).map((label) => ({
              id: Number(label.id),
              label: label.name,
              selected: selectedLabel === Number(label.id),
              onSelect: () => handleLabelChange(Number(label.id)),
            })),
          ]}
        />

        {isLoading && page === 1 ? (
          <div className="space-y-12">
            <div className="flex flex-col items-center justify-center py-20">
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
                <img src="/assets/logo/logo-corona.png" alt="Cargando..." className="w-12 h-12 object-contain" />
              </motion.div>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-x-6 lg:gap-x-8 gap-y-12 lg:gap-y-14">
              {[1,2,3,4,5,6,7,8,9,10].map(i => <div key={i} className="aspect-3/4 bg-white/5 animate-pulse rounded-3xl" />)}
            </div>
          </div>
        ) : showEmptyState ? (
          <div className="py-40 text-center">
            <p className="text-gray-500 uppercase tracking-[0.3em] font-bold">No hay artículos disponibles en esta categoría actualmente.</p>
          </div>
        ) : (
          <div className="space-y-20 relative z-0">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-x-6 lg:gap-x-8 gap-y-12 lg:gap-y-14">
              {visibleProducts.map((product: Product, index: number) => (
                <motion.div
                  key={product.product_id}
                  id={`product-${product.product_id}`}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.6,
                    delay: (index % pageSize) * 0.05,
                    ease: [0.21, 0, 0.07, 1]
                  }}
                  className="relative z-0"
                >
                  <ProductCard product={product} />
                </motion.div>
              ))}
            </div>

            {hasMore && (
              <div className="flex justify-center pt-12">
                <button
                  onClick={() => setPage(prev => prev + 1)}
                  disabled={isFetching}
                  className="px-12 py-4 bg-transparent border-2 border-secondary text-secondary text-[10px] font-black uppercase tracking-[0.3em] hover:bg-secondary hover:text-white transition-all disabled:opacity-50 rounded-full"
                >
                  {isFetching ? 'Cargando más piezas...' : 'Ver más artículos'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default CategoryPage;
