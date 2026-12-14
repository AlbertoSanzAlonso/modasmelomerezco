import React, { useEffect, useState } from 'react';
import { X, ShoppingBag, Trash2, Plus, Minus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCartStore } from "@/store/useCartStore";
import { getCartItemKey, formatOrderItemDetails, getProductUrlWithVariant } from '@/lib/productVariants';
import { getDiscountedLineTotal } from '@/lib/cartDiscount';
import { formatEur } from '@/lib/productOffer';
import { CartDiscountField } from '@/components/shop/CartDiscountField';
import { Button } from "@/components/ui/Button";
import { toDisplayImageUrl } from '@/lib/mediaUrl';

interface CartSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CartSidebar: React.FC<CartSidebarProps> = ({ isOpen, onClose }) => {
  const {
    items,
    removeItem,
    updateQuantity,
    subtotal,
    discountAmount,
    total,
    appliedDiscount,
  } = useCartStore();
  const [stockHints, setStockHints] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isOpen) setStockHints({});
  }, [isOpen]);

  const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
  const articlesLabel =
    totalUnits === 1 ? '1 artículo' : `${totalUnits} artículos`;

  if (!isOpen) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm z-100 animate-in fade-in duration-200"
      />

      {/* Sidebar */}
      <div
        className="fixed right-0 top-0 h-full w-full max-w-md bg-accent z-101 shadow-2xl flex flex-col text-secondary animate-in slide-in-from-right duration-300"
      >
            <div className="p-8 border-b border-secondary/5 flex justify-between items-center">
              <div className="flex items-center gap-3">
                <ShoppingBag className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-bold tracking-tight uppercase">Tu Carrito</h2>
                <span className="text-[10px] bg-secondary/5 px-2 py-1 rounded-full text-secondary/40">
                  {articlesLabel}
                </span>
              </div>
              <button type="button" aria-label="Cerrar carrito" onClick={onClose} className="p-2 hover:bg-secondary/5 rounded-full transition-colors">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-8 space-y-8">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center">
                  <ShoppingBag className="w-12 h-12 text-gray-800 mb-4" />
                  <p className="text-gray-500 mb-8">Tu carrito está vacío</p>
                  <Link to="/categoria/ropa" onClick={onClose} className="w-full max-w-[200px]">
                    <Button variant="outline" className="w-full">Empezar a comprar</Button>
                  </Link>
                </div>
              ) : (
                items.map((item) => {
                  const cartItemId = getCartItemKey(item.product_id, item.selectedVariant);
                  const line = getDiscountedLineTotal(item, appliedDiscount);
                  const maxStock = Math.max(0, item.selectedVariant.stock ?? 0);
                  const atMaxStock = maxStock > 0 && item.quantity >= maxStock;
                  return (
                    <div key={cartItemId} className="flex gap-6 group">
                      <Link
                        to={getProductUrlWithVariant(item, item.selectedVariant)}
                        onClick={onClose}
                        className="w-24 aspect-3/4 bg-secondary/5 overflow-hidden rounded-lg shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
                        aria-label={`Ver detalle de ${item.name}`}
                      >
                        <img src={toDisplayImageUrl(item.images[0]) || item.images[0]} alt={item.name} width={96} height={128} className="w-full h-full object-cover pointer-events-none" />
                      </Link>
                      <div className="flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex justify-between items-start mb-1">
                            <h3 className="text-sm font-bold leading-tight">{item.name}</h3>
                            <button 
                              type="button"
                              aria-label={`Eliminar ${item.name} del carrito`}
                              onClick={() => removeItem(cartItemId)}
                              className="text-gray-600 hover:text-red-500 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <p className="text-[10px] text-gray-500 uppercase tracking-widest mb-4">
                            {formatOrderItemDetails(
                              item.selectedVariant.size,
                              item.selectedVariant.color,
                              item.name,
                            )}
                          </p>
                        </div>
                        <div className="space-y-2">
                          <div className="flex justify-between items-end">
                            <div className="flex items-center border border-secondary/10 rounded-md overflow-hidden">
                              <button 
                                type="button"
                                aria-label="Reducir cantidad"
                                onClick={() => {
                                  updateQuantity(cartItemId, Math.max(1, item.quantity - 1));
                                  setStockHints((prev) => ({ ...prev, [cartItemId]: false }));
                                }}
                                className="p-1 hover:bg-secondary/5 text-secondary/60"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-8 text-center text-xs font-bold">{item.quantity}</span>
                              <button 
                                type="button"
                                aria-label="Aumentar cantidad"
                                onClick={() => {
                                  const ok = updateQuantity(cartItemId, item.quantity + 1);
                                  if (!ok || atMaxStock) {
                                    setStockHints((prev) => ({ ...prev, [cartItemId]: true }));
                                  } else {
                                    setStockHints((prev) => ({ ...prev, [cartItemId]: false }));
                                  }
                                }}
                                className={`p-1 text-secondary/60 ${atMaxStock ? 'opacity-40' : 'hover:bg-secondary/5'}`}
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <p className="font-bold text-sm text-secondary">
                              {line.hasDiscount ? (
                                <>
                                  <span className="text-secondary/40 line-through text-xs mr-1">
                                    {formatEur(line.original)}
                                  </span>
                                  {formatEur(line.discounted)}
                                </>
                              ) : (
                                <>{formatEur(line.discounted)}</>
                              )}
                            </p>
                          </div>
                          {stockHints[cartItemId] && (
                            <p className="text-[9px] font-bold tracking-wide text-primary uppercase">
                              No queda más stock de esta talla/color
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {items.length > 0 && (
              <div className="p-8 border-t border-secondary/5 bg-accent-dark space-y-6">
                <CartDiscountField />
                <div className="space-y-2 text-secondary">
                  {discountAmount > 0 && (
                    <>
                      <div className="flex justify-between text-xs text-secondary/40 uppercase tracking-widest">
                        <span>Subtotal</span>
                        <span>{formatEur(subtotal)}</span>
                      </div>
                      <div className="flex justify-between text-xs text-primary uppercase tracking-widest">
                        <span>Descuento</span>
                        <span>−{formatEur(discountAmount)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between items-center">
                    <p className="text-secondary/40 text-xs uppercase tracking-widest">Total Estimado</p>
                    <p className="text-2xl font-bold">{formatEur(total)}</p>
                  </div>
                </div>
                <Link to="/checkout" onClick={onClose}>
                  <Button className="w-full py-5 text-base font-black italic tracking-widest bg-primary hover:bg-primary-dark text-white shadow-xl shadow-primary/20" size="lg">Finalizar Compra</Button>
                </Link>
                <p className="text-[10px] text-secondary/40 text-center mt-6 uppercase tracking-widest">
                  Envío gratuito en pedidos superiores a 50€
                </p>
              </div>
            )}
          </div>
    </>
  );
};
