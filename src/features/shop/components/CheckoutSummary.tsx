import React from 'react';
import { Truck, ShieldCheck } from 'lucide-react';
import type { CartItem } from '@/types';
import { getCartItemKey, formatOrderItemDetails } from '@/lib/productVariants';
import { getDiscountedLineTotal } from '@/lib/cartDiscount';
import { formatEur } from '@/lib/productOffer';
import { useCartStore } from '@/store/useCartStore';
import { CartDiscountField } from '@/components/shop/CartDiscountField';
import { toDisplayImageUrl } from '@/lib/mediaUrl';

interface CheckoutSummaryProps {
  items: CartItem[];
  cartSubtotal: number;
  discountAmount: number;
  cartTotal: number;
  shippingCost: number;
  finalTotal: number;
  /** Si false, el código se introduce en el paso de pago (evita duplicar en desktop). */
  showDiscountField?: boolean;
}

export const CheckoutSummary: React.FC<CheckoutSummaryProps> = ({
  items,
  cartSubtotal,
  discountAmount,
  cartTotal,
  shippingCost,
  finalTotal,
  showDiscountField = true,
}) => {
  const appliedDiscount = useCartStore((s) => s.appliedDiscount);

  return (
    <div className="sticky top-32 space-y-8">
      <div className="bg-accent-dark p-8 border border-secondary/10 rounded-2xl shadow-xl">
        <h3 className="text-xs font-black tracking-[0.4em] uppercase mb-8 border-b border-secondary/5 pb-4 text-secondary">Resumen</h3>
        <div className="space-y-6 max-h-[400px] overflow-y-auto mb-8 pr-4">
          {items.map(item => {
            const line = getDiscountedLineTotal(item, appliedDiscount);
            return (
            <div key={getCartItemKey(item.product_id, item.selectedVariant)} className="flex gap-4">
              <div className="w-16 aspect-3/4 bg-secondary/10 rounded-lg overflow-hidden">
                <img src={item.images && item.images.length > 0 ? toDisplayImageUrl(item.images[0]) || item.images[0] : undefined} alt="" className="w-full h-full object-cover" />
              </div>
              <div className="flex-1 flex flex-col justify-center text-secondary">
                <p className="text-[10px] font-black uppercase tracking-tight">{item.name}</p>
                <p className="text-[9px] text-secondary/40 uppercase tracking-widest mt-1">{formatOrderItemDetails(item.selectedVariant.size, item.selectedVariant.color, item.name)} • Cantidad {item.quantity}</p>
              </div>
              <p className="text-xs font-bold self-center text-secondary">
                {line.hasDiscount ? (
                  <>
                    <span className="text-secondary/40 line-through text-[10px] mr-1">{formatEur(line.original)}</span>
                    {formatEur(line.discounted)}
                  </>
                ) : (
                  <>{formatEur(line.discounted)}</>
                )}
              </p>
            </div>
          );
          })}
        </div>

        {showDiscountField && (
          <div className="mb-6 pb-6 border-b border-secondary/5">
            <CartDiscountField compact />
          </div>
        )}
        
        <div className="space-y-4 border-t border-secondary/5 pt-6">
          <div className="flex justify-between text-xs text-secondary/40 uppercase tracking-widest">
            <span>Subtotal</span>
            <span>{formatEur(cartSubtotal)}</span>
          </div>
          {discountAmount > 0 && (
            <div className="flex justify-between text-xs text-primary uppercase tracking-widest">
              <span>Descuento</span>
              <span>−{formatEur(discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs text-secondary/40 uppercase tracking-widest">
            <span>Envío</span>
            <span className={shippingCost === 0 ? "text-primary font-bold" : "text-secondary font-bold"}>
              {shippingCost === 0 ? 'Gratis' : formatEur(shippingCost)}
            </span>
          </div>
          <div className="flex justify-between text-lg font-black uppercase tracking-tighter pt-4 border-t border-secondary/10 text-secondary">
            <span>Total</span>
            <span>{formatEur(finalTotal)}</span>
          </div>
          {discountAmount > 0 && (
            <p className="text-[9px] text-secondary/40 text-right">
              Productos: {formatEur(cartTotal)} + envío
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="p-6 border border-secondary/5 text-center bg-accent-dark rounded-2xl">
           <Truck className="w-5 h-5 mx-auto mb-3 text-primary" />
           <p className="text-[8px] font-black uppercase tracking-widest text-secondary/40">Envío 24/48h</p>
        </div>
        <div className="p-6 border border-secondary/5 text-center bg-accent-dark rounded-2xl">
           <ShieldCheck className="w-5 h-5 mx-auto mb-3 text-primary" />
           <p className="text-[8px] font-black uppercase tracking-widest text-secondary/40">Garantía de Calidad</p>
        </div>
      </div>
    </div>
  );
};
