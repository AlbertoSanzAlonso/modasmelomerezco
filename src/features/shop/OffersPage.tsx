import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { api } from '@/lib/api';
import { ProductCard } from '@/components/shop/ProductCard';
import { SeoHelmet } from '@/components/seo/SeoHelmet';

const OffersPage: React.FC = () => {
  const { data: products, isLoading } = useQuery({
    queryKey: ['products', 'on-offer'],
    queryFn: () => api.products.getOnOffer(true),
  });

  const list = products ?? [];
  const showEmpty = !isLoading && list.length === 0;

  return (
    <div className="bg-accent min-h-screen pt-12 pb-32 text-secondary">
      <SeoHelmet
        title="Rebajas"
        description="Piezas en oferta en Modas Me lo Merezco. Aprovecha los precios especiales de la temporada."
        path="/rebajas"
      />

      <div className="max-w-[1800px] mx-auto px-6 lg:px-12">
        <header className="mb-16 text-center">
          <span className="text-primary font-black tracking-[0.4em] uppercase text-xs mb-4 block">
            Precio especial
          </span>
          <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase italic mb-4 leading-none">
            Rebajas
          </h1>
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary/50">
            {isLoading
              ? 'Cargando ofertas…'
              : list.length === 0
                ? 'No hay rebajas activas ahora'
                : `${list.length} pieza${list.length === 1 ? '' : 's'} en oferta`}
          </p>
        </header>

        {isLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-x-6 lg:gap-x-8 gap-y-12 lg:gap-y-14">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="aspect-3/4 bg-white/5 animate-pulse rounded-3xl" />
            ))}
          </div>
        ) : showEmpty ? (
          <div className="py-24 text-center space-y-8">
            <p className="text-gray-500 uppercase tracking-[0.3em] font-bold">
              Ahora mismo no hay artículos en rebajas.
            </p>
            <Link
              to="/categoria/ropa"
              className="inline-flex text-[10px] font-black uppercase tracking-[0.3em] border-b border-secondary/20 pb-1 hover:text-primary hover:border-primary transition-colors"
            >
              Ver colección
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-x-6 lg:gap-x-8 gap-y-12 lg:gap-y-14">
            {list.map((product, index) => (
              <motion.div
                key={product.product_id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: (index % 12) * 0.04 }}
              >
                <ProductCard product={product} />
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default OffersPage;
